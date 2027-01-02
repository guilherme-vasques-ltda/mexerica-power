import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

let front: () => boolean = () => true
let now = 1000
const app = Object.assign(new EventEmitter(), { isActive: () => true })
const handlers = new Map<string, (event: unknown, value?: unknown) => unknown>()

class Page extends EventEmitter {
  mainFrame = { url: 'mexerica://corner' }
  focused = 0
  ipc = { handle: (name: string, fn: never) => handlers.set(name, fn) }
  setWindowOpenHandler() {}
  send() {}
  focus() {
    this.focused++
  }
  isDestroyed() {
    return false
  }
}
class Win extends EventEmitter {
  static readonly getFocusedWindow = () => null
  webContents = new Page()
  contentView = { addChildView() {} }
  keyed = false
  shown = false
  focusCalls = 0
  isDestroyed = () => false
  isVisible = () => this.shown
  isFocused = () => this.keyed
  showInactive = () => {
    this.shown = true
  }
  focus = () => {
    this.focusCalls++
    this.keyed = true
  }
  getBounds = () => ({ x: 0, y: 0, width: 350, height: 233 })
  setBounds() {}
  setPosition() {}
  setAlwaysOnTop() {}
  setContentProtection() {}
  getNativeWindowHandle = () => Buffer.alloc(8, 1)
}
const area = { workArea: { x: 0, y: 0, width: 1400, height: 900 } }

mock.module('electron', {
  namedExports: {
    app,
    BrowserWindow: Win,
    screen: {
      getDisplayNearestPoint: () => area,
      getDisplayMatching: () => area,
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    },
  },
})
mock.module('../../../sidebar-gestures.ts', {
  namedExports: {
    loadNativeGestures: () => ({ isFrontmostApp: () => front(), keepOthersActive: () => true }),
  },
})
mock.module('../stays-behind.ts', { namedExports: { staysBehind() {} } })
mock.module('../window-appearance.ts', { namedExports: { appearanceArgs: () => [] } })

const { createCornerWindow } = await import('./window.ts')
const real = process.platform
const id = '0'.repeat(36)

function card(t: import('node:test').TestContext) {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  t.after(() => Object.defineProperty(process, 'platform', { value: real }))
  t.mock.method(performance, 'now', () => now)
  const acted: unknown[] = []
  const guest = { webContents: new Page(), setVisible() {}, setBorderRadius() {}, setBounds() {} }
  const corner = createCornerWindow(
    'mexerica://corner',
    '/p',
    guest as never,
    () => {},
    (a) => void acted.push(a),
    'x',
  )
  const win = corner.win as unknown as Win

  t.after(() => win.emit('closed'))
  corner.display({ state: { mode: 'asking', question: { id } } } as never)
  now += 5000
  const yes = () =>
    handlers.get([...handlers.keys()].find((k) => k.endsWith(':action'))!)!(
      { senderFrame: win.webContents.mainFrame },
      { type: 'answer', id, yes: true },
    )

  return { acted, yes, win, display: corner.display }
}

test('a focused panel cannot approve behind another app, and returning does not send', async (t) => {
  front = () => false
  const { acted, yes, win } = card(t)

  win.keyed = true
  assert.equal(await yes(), 'focus-required')
  assert.deepEqual(acted, [])
  assert.equal(win.focusCalls, 0)
  front = () => true
  app.emit('did-become-active')
  assert.equal(win.focusCalls, 1)
  assert.deepEqual(acted, [])
  await yes()
  assert.deepEqual(acted, [{ type: 'answer', id, yes: true }])
})

test('a failed native lookup cannot approve', async (t) => {
  front = () => {
    throw new Error('Native lookup unavailable')
  }
  const { acted, yes, win } = card(t)

  win.keyed = true
  assert.equal(await yes(), 'focus-required')
  assert.deepEqual(acted, [])
})

test('returning gives the same question its focus back once, without answering', async (t) => {
  front = () => false
  const { acted, yes, win } = card(t)

  front = () => true
  app.emit('did-become-active')
  const initial = win.focusCalls
  const other = new Win()

  win.keyed = false
  now += 100
  app.emit('browser-window-focus', {}, other)
  assert.equal(win.focusCalls, initial + 1)
  assert.deepEqual(acted, [])
  await yes()
  assert.deepEqual(acted, [{ type: 'answer', id, yes: true }])

  win.keyed = false
  app.emit('browser-window-focus', {}, other)
  assert.equal(win.focusCalls, initial + 1)
})

test('focus recovery never follows a late window, a new question or another app', async (t) => {
  front = () => false
  const { acted, display, win } = card(t)
  const other = new Win()

  front = () => true
  app.emit('did-become-active')
  const initial = win.focusCalls

  now += 1001
  win.keyed = false
  app.emit('browser-window-focus', {}, other)
  assert.equal(win.focusCalls, initial)

  app.emit('did-become-active')
  app.emit('did-resign-active')
  app.emit('browser-window-focus', {}, other)
  assert.equal(win.focusCalls, initial)

  app.emit('did-become-active')
  display({ state: { mode: 'asking', question: { id: '1'.repeat(36) } } } as never)
  app.emit('browser-window-focus', {}, other)
  assert.equal(win.focusCalls, initial)
  assert.deepEqual(acted, [])
})
