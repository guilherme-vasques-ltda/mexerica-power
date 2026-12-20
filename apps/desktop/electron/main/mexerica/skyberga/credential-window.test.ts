// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'
import { captureHeld } from '../../../mexerica/vault-totp/capture-guard.ts'
import type { BrowserWindowConstructorOptions, WebContents } from 'electron'

type Call = (event: unknown, ...args: unknown[]) => Promise<unknown>
const parent = { isDestroyed: () => false, isVisible: () => true }
const sender = new EventEmitter() as WebContents
const windows: FakeWindow[] = []

class FakeWindow extends EventEmitter {
  static readonly fromWebContents = (contents: unknown) => (contents === sender ? parent : null)
  destroyed = false
  protected = false
  focused = false
  pasted = false
  call?: Call
  readonly webContents = Object.assign(new EventEmitter(), {
    ipc: {
      handle: (_channel: string, call: Call) => {
        this.call = call
      },
    },
    mainFrame: { url: '' },
    session: Object.assign(new EventEmitter(), {
      setPermissionRequestHandler: () => {},
      setPermissionCheckHandler: () => {},
    }),
    setWindowOpenHandler: () => {},
    loadURL: async (url: string) => {
      this.webContents.mainFrame.url = url
      this.emit('ready-to-show')
    },
    paste: () => {
      this.pasted = true
    },
  })
  readonly options: BrowserWindowConstructorOptions
  constructor(options: BrowserWindowConstructorOptions) {
    super()
    this.options = options
    windows.push(this)
  }
  setContentProtection(on: boolean) {
    this.protected = on
  }
  setMenuBarVisibility() {}
  show() {}
  focus() {
    this.focused = true
  }
  isFocused = () => this.focused
  isDestroyed = () => this.destroyed
  destroy() {
    this.destroyed = true
    this.emit('closed')
  }
}

mock.module('electron', { namedExports: { BrowserWindow: FakeWindow } })
mock.module('../../../auth/token-store.ts', { namedExports: { secureStorageEnabled: () => true } })
const { credentialDialogs } = await import('./credential-window.ts')

test('the credential window owns its IPC, blocks capture and closes before the next request', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  t.after(() => Object.defineProperty(process, 'platform', platform))
  let stops = 0
  let saves = 0
  const open = credentialDialogs(async () => {
    stops++
  })
  const actions = {
    slot: 'byok' as const,
    current: () => true,
    ending: '•••• 4321',
    test: async (key: string) => key === 'fixture-only',
    save: async () => {
      saves++

      return true
    },
  }
  const first = open(sender, actions)

  await Promise.resolve()
  const win = windows.at(-1)!
  const { webContents } = win
  const event = { sender: webContents, senderFrame: webContents.mainFrame }

  assert.equal(win.options.parent, parent)
  assert.equal(win.options.modal, true)
  assert.equal(win.options.webPreferences?.sandbox, true)
  assert.equal(win.options.webPreferences?.nodeIntegration, false)
  assert.equal(win.protected, true)
  assert.equal(stops, 1)
  assert.equal(win.focused, true)
  assert.equal(captureHeld(), true)
  assert.equal(await open(sender, actions), false)
  assert.doesNotMatch(webContents.mainFrame.url, /4321|fixture-only/)
  assert.equal(await win.call!(event, 'ending'), '•••• 4321')
  assert.equal(
    await win.call!({ ...event, senderFrame: { ...event.senderFrame } }, 'test', 'fixture-only'),
    'denied',
  )
  assert.equal(await win.call!({ ...event, sender }, 'test', 'fixture-only'), 'denied')
  assert.equal(await win.call!(event, 'paste'), 'pasted')
  assert.equal(win.pasted, true)
  assert.equal(await win.call!(event, 'test', 'fixture-only', 'extra'), 'denied')
  assert.equal(await win.call!(event, 'save', 'fixture-only'), 'untested')
  assert.equal(await win.call!(event, 'test', 'fixture-only'), 'tested')
  assert.equal(await win.call!(event, 'save', 'fixture-only'), 'saved')
  assert.equal(await first, true)
  assert.equal(saves, 1)
  assert.equal(captureHeld(), false)

  const second = open(sender, actions)

  await Promise.resolve()
  const next = windows.at(-1)!

  assert.notEqual(win, next)
  sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.equal(await second, false)
  assert.equal(captureHeld(), false)
})
