import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { before, beforeEach, mock, test } from 'node:test'

import { LOCALES } from '../../../../src/i18n/languages.ts'
import { authSession } from '../../../auth-session.ts'
import { setActiveLocale, setMessages } from '../../i18n.ts'

import type { workspaceDialogs as workspaceDialogsType } from './workspace-dialog.ts'
import type { EditHost } from './workspace-edits.ts'
import type { BrowserWindow } from 'electron'

const windows: { modal?: Window; failLoad: boolean } = { failLoad: false }

class Window extends EventEmitter {
  visible = false
  focused = false
  destroyed = false
  html = ''
  contents = Object.assign(new EventEmitter(), {
    mainFrame: {},
    setWindowOpenHandler: (handler: () => { action: string }) =>
      assert.equal(handler().action, 'deny'),
  })
  webContents = this.contents

  constructor(options?: { modal?: boolean }) {
    super()
    if (options?.modal) windows.modal = this
  }

  isDestroyed() {
    return this.destroyed
  }

  isVisible() {
    return this.visible
  }

  isFocused() {
    return this.focused
  }

  show() {
    this.visible = true
    this.emit('show')
    this.focus()
  }

  focus() {
    this.focused = true
    this.emit('focus')
  }

  blur() {
    this.focused = false
    this.emit('blur')
  }

  destroy() {
    this.destroyed = true
    this.emit('closed')
  }

  async loadURL(url: string) {
    if (windows.failLoad) throw new Error('test load failure')
    this.html = decodeURIComponent(url.split(',')[1])
  }

  action(path: string, initiator = this.contents.mainFrame) {
    let prevented = false

    this.contents.emit('will-navigate', {
      url: `https://nuphos-dialog.invalid${path}?`,
      initiator,
      preventDefault: () => {
        prevented = true
      },
    })
    assert.equal(prevented, true)
  }

  key(key: string) {
    let prevented = false

    this.contents.emit(
      'before-input-event',
      {
        preventDefault: () => {
          prevented = true
        },
      },
      { key },
    )

    return prevented
  }
}

let workspaceDialogs: typeof workspaceDialogsType
const owner = 'account-a'
const card = (): Parameters<EditHost['approve']>[0] => ({
  scope: {
    owner,
    deviceOwner: owner,
    actor: owner,
    team: 'team',
    chat: 'chat',
    turn: 'turn',
    device: 'device',
    folder: 'folder',
    requestId: 'request-a',
    offerHash: 'a'.repeat(64),
    mode: 'automatic',
    turnOrigin: 'owner',
  },
  path: 'project/AGENTS.md',
  diff: `@@ 1 @@\n-${'x'.repeat(8192)}\n+<script>alert(1)</script>&end`,
  hash: 'b'.repeat(64),
})

const summary = {
  path: 'project/AGENTS.md',
  added: 17,
  removed: 2,
  alerts: ['special-target', 'mode-or-executable', 'mass-removal', 'not-owner-turn'],
  requestId: 'request-a',
}

before(async () => {
  mock.module('electron', { namedExports: { BrowserWindow: Window } })
  ;({ workspaceDialogs } = await import('./workspace-dialog.ts'))
})

beforeEach(() => {
  authSession.set('session-a', owner)
  windows.failLoad = false
})

function modal() {
  assert.ok(windows.modal)

  return windows.modal
}

function setup(active = () => true) {
  const parent = new Window()

  return { parent, ...workspaceDialogs(parent as unknown as BrowserWindow, owner, active) }
}

test('approves only the displayed hash after a full second, never on Enter', async (t) => {
  const now = t.mock.method(performance, 'now', () => 0)
  const { approve } = setup()
  const request = card()
  const result = approve(request)
  const dialog = modal()

  dialog.emit('ready-to-show')
  now.mock.mockImplementation(() => 1000)
  assert.equal(dialog.key('Enter'), true)
  assert.equal(dialog.destroyed, false)
  dialog.action('/confirm', {})
  assert.equal(dialog.destroyed, false)
  assert.ok(dialog.html.includes('project/AGENTS.md'))
  assert.ok(dialog.html.includes(request.diff.split('\n')[1]))
  assert.ok(dialog.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;&amp;end'))
  assert.ok(!dialog.html.includes('<script>'))
  dialog.action('/confirm')
  assert.deepEqual(await result, { hash: request.hash, user: owner })
})

test('the resource card binds its arguments to one owner decision, invalidated on logout', async (t) => {
  const { approveResource } = await import('./resource-dialog.ts')
  const now = t.mock.method(performance, 'now', () => 0)
  const { parent } = setup()
  const ask = approveResource({
    parent: parent as unknown as BrowserWindow,
    directory: '/test',
    root: '/project',
    active: () => true,
    current: () => ({ owner, device: 'computer', server: 'https://example.invalid' }),
  })
  const request = {
    name: 'example',
    hash: 'e'.repeat(64),
    details: '<script>ignored</script>',
    signal: new AbortController().signal,
    script: false,
  }
  const pending = ask(request)
  const dialog = modal()

  dialog.emit('ready-to-show')
  now.mock.mockImplementation(() => 1000)
  assert.ok(dialog.html.includes(request.hash))
  assert.ok(dialog.html.includes('&lt;script&gt;ignored&lt;/script&gt;'))
  dialog.action('/confirm')
  if (process.platform === 'darwin') {
    await assert.rejects(pending)

    return
  }
  const consume = await pending

  consume()
  assert.throws(consume)
  const revoked = ask(request)

  modal().emit('ready-to-show')
  now.mock.mockImplementation(() => 2000)
  modal().action('/confirm')
  const verify = await revoked

  authSession.set(null, null)
  assert.throws(verify)
})

test('hidden, early and refocused actions do not approve', async (t) => {
  const now = t.mock.method(performance, 'now', () => 0)
  const { approve } = setup()
  const hidden = approve(card())

  modal().action('/confirm')
  assert.equal(await hidden, null)
  const early = approve(card())

  modal().emit('ready-to-show')
  now.mock.mockImplementation(() => 999)
  modal().action('/confirm')
  assert.equal(await early, null)
  const refocused = approve(card())

  modal().emit('ready-to-show')
  now.mock.mockImplementation(() => 2100)
  modal().blur()
  modal().focus()
  modal().action('/confirm')
  assert.equal(await refocused, null)
})

test('decline, Escape, destroyed parent and renderer crash all close', async () => {
  const { parent, approve } = setup()
  const declined = approve(card())

  modal().action('/cancel')
  assert.equal(await declined, null)
  const escaped = approve(card())

  assert.equal(modal().key('Escape'), true)
  assert.equal(await escaped, null)
  const crashed = approve(card())

  modal().contents.emit('render-process-gone')
  assert.equal(await crashed, null)
  const closed = approve(card())

  parent.destroy()
  assert.equal(await closed, null)
  assert.equal(modal().destroyed, true)
  assert.equal(parent.listenerCount('closed'), 0)
})

test('an isolated document that fails to load does not leave a prompt open', async () => {
  windows.failLoad = true
  const { approve } = setup()

  assert.equal(await approve(card()), null)
  assert.equal(modal().destroyed, true)
})

test('expiry and lab deactivation close even before any input', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const now = t.mock.method(performance, 'now', () => 0)
  let active = true
  const { approve } = setup(() => active)
  const expired = approve(card())

  now.mock.mockImplementation(() => 45_000)
  t.mock.timers.tick(100)
  assert.equal(await expired, null)
  const revoked = approve(card())

  active = false
  t.mock.timers.tick(100)
  assert.equal(await revoked, null)
  assert.equal(modal().destroyed, true)
})

test('rejects wrong owner, malformed hash, changed preview and a changed account', async () => {
  const { approve, summarize } = setup()
  const request = card()

  assert.equal(await approve({ ...request, scope: { ...request.scope, owner: 'account-b' } }), null)
  assert.equal(await approve({ ...card(), hash: 'not-a-digest' }), null)
  const changed = card()
  const changing = approve(changed)

  changed.hash = 'c'.repeat(64)
  modal().action('/confirm')
  assert.equal(await changing, null)
  const pending = approve(card())

  authSession.set('session-b', 'account-b')
  assert.equal(await pending, null)
  assert.equal(modal().destroyed, true)
  assert.equal(await summarize(summary), false)
  authSession.set('session-a', owner)
  assert.equal(await approve(card()), null)
})

test('shows actual localized counts and warnings; only deliberate Undo returns true', async (t) => {
  const now = t.mock.method(performance, 'now', () => 0)
  const { summarize } = setup()
  const keys = [
    'Other programs may automatically load or run this file.',
    'The file is executable or its permissions changed.',
    'This change removes a folder or many files.',
    'The owner did not start this turn.',
  ]

  t.after(() => {
    setMessages({})
    setActiveLocale('en')
  })
  for (const { code } of LOCALES) {
    if (code === 'en') continue
    const texts = JSON.parse(
      readFileSync(new URL(`../../../../src/i18n/locales/${code}.json`, import.meta.url), 'utf8'),
    ) as Record<string, string>

    for (const key of keys) assert.ok(texts[key], `${code}: ${key}`)
    if (code === 'pt-BR') {
      setActiveLocale(code)
      setMessages(texts)
    }
  }

  const undo = summarize({ ...summary, alerts: [...summary.alerts, '<b>extra</b>'] })
  const dialog = modal()

  assert.ok(dialog.html.includes('Linhas: +17 / −2'))
  assert.ok(dialog.html.includes('Avisos:'))
  assert.ok(dialog.html.includes('Outros programas podem carregar ou executar este arquivo'))
  assert.ok(dialog.html.includes('&lt;b&gt;extra&lt;/b&gt;'))
  assert.ok(dialog.html.includes(summary.requestId))
  assert.ok(dialog.html.includes('Desfazer'))
  dialog.emit('ready-to-show')
  now.mock.mockImplementation(() => 1000)
  dialog.action('/confirm')
  assert.equal(await undo, true)
  const close = summarize(summary)

  modal().action('/cancel')
  assert.equal(await close, false)
})
