import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { before, beforeEach, mock, test } from 'node:test'

import { themes } from '../../../packages/design-tokens/src/tokens.mjs'
import { LOCALES } from '../src/i18n/languages.ts'

import { appDialogHtml } from './app-dialog-html.ts'
import { setActiveLocale, setMessages } from './main/i18n.ts'

import type { Locale } from '../src/i18n/languages.ts'

class FakeWindow extends EventEmitter {
  static readonly windows: FakeWindow[] = []
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: {},
    setWindowOpenHandler: () => {},
  })
  destroyed = false
  readonly options: Record<string, unknown>
  constructor(options: Record<string, unknown> = {}) {
    super()
    this.options = options
    FakeWindow.windows.push(this)
  }
  isDestroyed() {
    return this.destroyed
  }
  destroy() {
    this.destroyed = true
    this.emit('closed')
  }
  show() {}
  loadURL() {
    return Promise.resolve()
  }
}
let showAppDialog: typeof import('./app-dialog.ts').showAppDialog

before(async () => {
  mock.module('electron', { namedExports: { BrowserWindow: FakeWindow } })
  ;({ showAppDialog } = await import('./app-dialog.ts'))
})
beforeEach(() => {
  FakeWindow.windows.length = 0
})
const opts = { title: 'Approve', message: 'Proceed?', confirmLabel: 'Confirm' }

function navigate(win: FakeWindow, url: string, initiator = win.webContents.mainFrame) {
  let prevented = false

  win.webContents.emit('will-navigate', {
    url,
    initiator,
    preventDefault: () => {
      prevented = true
    },
  })
  assert.equal(prevented, true)
}

test('untrusted text cannot inject markup or a confirmation action', () => {
  const html = appDialogHtml({
    title: '<script>evil()</script>',
    message: '<form action="https://nuphos-dialog.invalid/confirm">',
    detail: '&secret',
    confirmLabel: '<img>',
  })

  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&lt;form'))
  assert.ok(html.includes('&amp;secret'))
  assert.ok(html.includes('<button autofocus>Cancel</button>'))
  assert.ok(html.includes("default-src 'none'"))
})

test('only the isolated document can confirm; no renderer preload or scripts', async () => {
  const result = showAppDialog(null, opts)
  const win = FakeWindow.windows[0]
  const prefs = win.options.webPreferences as Record<string, unknown>

  assert.equal(prefs.sandbox, true)
  assert.equal(prefs.javascript, false)
  assert.equal(prefs.nodeIntegration, false)
  assert.equal(prefs.preload, undefined)
  navigate(win, 'https://nuphos-dialog.invalid/confirm', {})
  assert.equal(win.destroyed, false)
  navigate(win, 'https://attacker.example/confirm')
  assert.equal(win.destroyed, false)
  navigate(win, 'https://nuphos-dialog.invalid/confirm?')
  assert.equal(await result, true)
})

test('closing or Escape cancels and never authorizes', async () => {
  const closed = showAppDialog(null, opts)

  FakeWindow.windows[0].destroy()
  assert.equal(await closed, false)
  const escaped = showAppDialog(null, opts)

  FakeWindow.windows[1].webContents.emit(
    'before-input-event',
    { preventDefault() {} },
    { key: 'Escape' },
  )
  assert.equal(await escaped, false)
})

test('parent destruction cancels; separate requests never share approval', async () => {
  const parent = new FakeWindow()
  const a = showAppDialog(parent as never, opts)
  const b = showAppDialog(parent as never, opts)

  navigate(FakeWindow.windows[1], 'https://nuphos-dialog.invalid/confirm')
  assert.equal(await a, true)
  assert.equal(FakeWindow.windows[2].destroyed, false)
  parent.destroy()
  assert.equal(await b, false)
  assert.equal(parent.listenerCount('closed'), 0)
})

test('an informational dialog cannot approve an action', async () => {
  const result = showAppDialog(null, { title: 'Update', message: 'Ready' })
  const win = FakeWindow.windows[0]

  navigate(win, 'https://nuphos-dialog.invalid/confirm')
  assert.equal(win.destroyed, false)
  navigate(win, 'https://nuphos-dialog.invalid/cancel')
  assert.equal(await result, false)
})

test('every color is a theme token, in the light and the dark theme', () => {
  const html = appDialogHtml(opts)
  const tokens = new Set(
    [...Object.values(themes.light), ...Object.values(themes.dark)]
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.toLowerCase()),
  )
  const hexes = html.match(/#[0-9a-f]{3,8}\b/gi) ?? []

  assert.ok(hexes.length > 0)
  for (const hex of hexes) assert.ok(tokens.has(hex.toLowerCase()), `not a theme color: ${hex}`)
  assert.ok(!/\b(rgb|rgba|hsl|hsla)\(/i.test(html))
  assert.ok(!/#7c3aed|#a78bfa/i.test(html))
  for (const theme of [themes.light, themes.dark]) {
    assert.ok(html.includes(String(theme['action.primary'])))
    assert.ok(html.includes(String(theme['line.focus'])))
  }
  assert.match(
    html,
    new RegExp(
      `\\.confirm \\{ background: light-dark\\(${themes.light['action.primary']},${themes.dark['action.primary']}\\)`,
    ),
  )
})

test('the Cancel and OK buttons are translated in every language', () => {
  const messages = Object.fromEntries(
    LOCALES.filter(({ code }) => code !== 'en').map(({ code }) => [
      code,
      JSON.parse(
        readFileSync(new URL(`../src/i18n/locales/${code}.json`, import.meta.url), 'utf8'),
      ) as Record<string, string>,
    ]),
  )

  try {
    for (const [code, texts] of Object.entries(messages)) {
      setMessages(texts)
      setActiveLocale(code as Locale)
      assert.ok(texts.Cancel && texts.OK, `${code}: Cancel and OK need a translation`)
      assert.ok(appDialogHtml(opts).includes(`<button autofocus>${texts.Cancel}</button>`), code)
      assert.ok(
        appDialogHtml({ title: 'Update', message: 'Ready' }).includes(`>${texts.OK}</button>`),
        code,
      )
      assert.ok(appDialogHtml(opts).includes(`<html lang="${code}">`), code)
    }
    assert.equal(messages['pt-BR'].Cancel, 'Cancelar')
  } finally {
    setMessages({})
    setActiveLocale('en')
  }
})
