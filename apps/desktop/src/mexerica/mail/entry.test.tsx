// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { MailOp, MailState } from '../../../shared/mexerica/mail-contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

mock.module('../../components/useReadyUpdate', () => ({
  useReadyUpdate: () => null,
  useUpdaterState: () => ({ kind: 'idle' }),
}))
mock.module('../../components/useChangelog', () => ({
  useChangelog: () => ({
    entries: [],
    unread: false,
    markSeen: () => {},
    readerEntry: null,
    openEntry: () => {},
    closeReader: () => {},
  }),
}))

const OFF: MailState = { mail: { version: 1, providers: ['imap'], features: [] }, active: false }

/** What the pretend server answers when asked about E-mail. */
let server: MailState | null | 'broken'
let asked: number
/** Holds the next answer until the test lets it go. */
let hold: Promise<void> | undefined

Object.assign(dom, {
  api: {
    mexericaMail: async (_user: string, _team: string, op: MailOp) => {
      assert.equal(op.kind, 'state')
      asked++
      await hold
      if (server === 'broken') throw buildAtlasError('No', 'internal_error')

      return server
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { buildAtlasError } = await import('../../../electron/atlas/error')
const { queryClient } = await import('../../lib/query/client')
const { AppRail } = await import('../shell/AppRail')
const { MailPage } = await import('./MailPage')
const { mailKeys } = await import('./queries')
const { useMailEntry } = await import('./use-mail-entry')

const scope = { teamId: 'team', userId: 'ana' }
let close: (() => Promise<void>) | undefined

/** The rail with its E-mail entry, and the page once the entry is pressed. */
function Screen() {
  const [open, setOpen] = useState(false)
  const mail = useMailEntry(scope)

  return createElement(
    'div',
    null,
    createElement(AppRail, {
      mail: mail ? { ...mail, active: open, onOpen: () => setOpen(true) } : undefined,
      onOpenSettings: () => {},
      onOpenUserSettings: () => {},
      onLogout: () => {},
    }),
    open && createElement(MailPage, scope),
  )
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  close = async () => {
    await act(async () => root.unmount())
    container.remove()
  }
  await act(async () => root.render(createElement(Screen)))
  await settle()
}

const button = (name: string) =>
  [
    ...(dom.document.body.querySelectorAll('button') as unknown as Iterable<HTMLButtonElement>),
  ].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)
const marked = () => Boolean(dom.document.body.querySelector('[data-mail-failed]'))
const click = async (name: string) => {
  const found = button(name)

  assert.ok(found, `no button "${name}" in: ${dom.document.body.textContent ?? ''}`)
  await act(async () => found.click())
  await settle()
}
const askAgain = async () => {
  await act(() => queryClient.refetchQueries({ queryKey: mailKeys.state(scope) }))
  await settle()
}

beforeEach(() => {
  queryClient.clear()
  asked = 0
  hold = undefined
})
afterEach(async () => {
  await close?.()
})

test('a failing server does not read as a server without E-mail, and can be tried again', async () => {
  server = 'broken'
  await render()

  assert.ok(button("Email didn't load."), dom.document.body.textContent ?? '')
  assert.ok(marked())

  // Opening the page reads again; the entry stays while it does and after it fails once more.
  await click("Email didn't load.")
  assert.ok(button("Email didn't load."))
  await click('Try again')
  assert.ok(button("Email didn't load."))

  server = OFF
  const before = asked

  await click('Try again')
  assert.equal(asked, before + 1)
  assert.ok(button('Email'))
  assert.equal(marked(), false)
  assert.ok(button('Turn on Email'))
})

test('trying again keeps the keyboard on the button, and says when the server has no E-mail', async () => {
  server = 'broken'
  await render()
  await click("Email didn't load.")

  const retry = button('Try again')!

  for (const answer of ['broken', null] as const) {
    let release = () => {}

    server = answer
    hold = new Promise((resolve) => {
      release = resolve
    })
    retry.focus()
    await click('Try again')
    assert.equal(retry.textContent, 'Loading…')
    assert.equal(retry.getAttribute('aria-disabled'), 'true')
    assert.equal(dom.document.activeElement as unknown, retry)

    const before = asked

    await act(async () => retry.click())
    assert.equal(asked, before)
    release()
    await settle()
    if (answer === 'broken') {
      assert.equal(retry.textContent, 'Try again')
      assert.equal(dom.document.activeElement as unknown, retry)
    }
  }
  assert.match(dom.document.body.textContent ?? '', /This server doesn't have Email\./)
  assert.equal(button('Try again'), undefined)
})

test('a server without E-mail has no entry, even when a later read fails', async () => {
  server = null
  await render()
  assert.equal(button('Email'), undefined)
  assert.equal(button("Email didn't load."), undefined)

  server = 'broken'
  await askAgain()
  assert.equal(asked, 2)
  assert.equal(button("Email didn't load."), undefined)
})

test('E-mail turned off keeps its plain entry, and a later failure does not mark it', async () => {
  server = OFF
  await render()
  assert.ok(button('Email'))

  server = 'broken'
  await askAgain()
  assert.ok(button('Email'))
  assert.equal(marked(), false)
})
