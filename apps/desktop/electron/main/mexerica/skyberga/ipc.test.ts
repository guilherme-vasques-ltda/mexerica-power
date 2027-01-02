// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import type {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  IpcMain,
  Rectangle,
  WebContents,
} from 'electron'

import { SKYBERGA_IPC, SKYBERGA_POINT_IPC } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  PointPinCommand,
  PointReplyCommand,
  SessionSnapshot,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createSkybergaBridge, createSkybergaPreloadApi } from '../../../preload-parts/skyberga.ts'

import { setActiveLocale } from '../../i18n.ts'

import { createSkybergaHudWindow } from './hud-window.ts'
import { registerSkybergaIpc } from './ipc.ts'
import type { SkybergaSessionController } from './session-controller.ts'

const owner = { deviceId: 'desk', userId: 'owner', conversationId: 'chat' }
const snapshot: SessionSnapshot = {
  sessionId: 'session',
  generation: 1,
  revision: 1,
  mode: 'show',
  jevSource: 'cloud',
  decision: { source: 'cloud', consent: false, availability: 'offline' },
  state: 'idle',
  activity: 'none',
  pauseReason: null,
  error: null,
  overlay: null,
  approval: null,
  selection: null,
}

test('IPC authenticates the exact frame, current document and approval focus and validates snapshots', async () => {
  const writes: unknown[] = []
  const frame = {
    url: 'file:///skyberga-hud.html',
    send: (channel: string, value: unknown) => writes.push({ channel, value }),
  }
  const sender = Object.assign(new EventEmitter(), { mainFrame: frame, isDestroyed: () => false })
  let publish!: (value: SessionSnapshot) => void
  let commands = 0
  let ticket: string | null = null
  let pressed: string | null = null
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const controller = {
    subscribe(callback: typeof publish) {
      publish = callback

      return () => {}
    },
    owns: () => true,
    snapshot: () => snapshot,
    async command() {
      commands++

      return { ok: true, snapshot }
    },
  } as unknown as SkybergaSessionController
  const ipc = {
    handle: (name: string, handler: (...args: unknown[]) => unknown) => handlers.set(name, handler),
    removeHandler: (name: string) => handlers.delete(name),
  } as unknown as IpcMain
  const dispose = registerSkybergaIpc(ipc, controller, (source: WebContents) =>
    source === (sender as unknown as WebContents)
      ? {
          url: 'file:///skyberga-hud.html',
          owner: () => owner,
          approvalFocused: (id) => ticket === id,
          personPressed: async (id) => pressed === id,
        }
      : undefined,
  )
  const good = { sender, senderFrame: frame }
  const spoof = { sender, senderFrame: { ...frame } }
  const command = handlers.get(SKYBERGA_IPC.command)!
  const read = handlers.get(SKYBERGA_IPC.getSnapshot)!
  const approval = {
    type: 'respondApproval',
    sessionId: 'session',
    generation: 1,
    ticketId: 'ticket',
    decision: 'approve',
  }

  assert.equal(read(spoof), null)
  assert.deepEqual(read(good), snapshot)
  assert.deepEqual(await command(good, { ...approval, rawArgs: 'private' }), {
    ok: false,
    error: 'invalid_command',
  })
  assert.deepEqual(await command(good, approval), { ok: false, error: 'policy_denied' })
  pressed = 'another'
  assert.deepEqual(await command(good, approval), { ok: false, error: 'policy_denied' })
  assert.equal(commands, 0)
  pressed = 'ticket'
  assert.deepEqual(await command(good, approval), { ok: true, snapshot }, 'a real click, unfocused')
  assert.deepEqual(await command(spoof, approval), { ok: false, error: 'policy_denied' })
  pressed = null
  commands = 0
  ticket = 'ticket'
  assert.deepEqual(await command(spoof, approval), { ok: false, error: 'policy_denied' })
  assert.deepEqual(await command(good, approval), { ok: true, snapshot })
  assert.equal(commands, 1)
  publish({ ...snapshot, token: 'private' } as SessionSnapshot)
  publish(snapshot)
  assert.deepEqual(writes, [{ channel: SKYBERGA_IPC.snapshot, value: snapshot }])
  frame.url = 'https://example.test/'
  publish(snapshot)
  assert.equal(writes.length, 1)
  dispose()
  assert.equal(handlers.size, 0)
})

test('the page that left the conversation hears the end of its session, and nothing else of it', () => {
  const writes: SessionSnapshot[] = []
  const page = (url = 'app://./index.html') => {
    const frame = { url, send: (_: string, value: SessionSnapshot) => writes.push(value) }

    return Object.assign(new EventEmitter(), { mainFrame: frame, isDestroyed: () => false })
  }
  const sender = page()
  const other = page()
  let where: typeof owner | null = owner
  let publish!: (value: SessionSnapshot) => void
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const controller = {
    subscribe(callback: typeof publish) {
      publish = callback

      return () => {}
    },
    owns: (from: typeof owner) => from.conversationId === 'chat',
    snapshot: () => null,
  } as unknown as SkybergaSessionController
  const dispose = registerSkybergaIpc(
    {
      handle: (name: string, handler: (...args: unknown[]) => unknown) =>
        handlers.set(name, handler),
      removeHandler: (name: string) => handlers.delete(name),
    } as unknown as IpcMain,
    controller,
    (source: WebContents) => ({
      url: 'app://./index.html',
      owner: () =>
        source === (other as unknown as WebContents)
          ? { ...owner, conversationId: 'another' }
          : where,
      approvalFocused: () => false,
    }),
  )
  const read = handlers.get(SKYBERGA_IPC.getSnapshot)!
  const stopped: SessionSnapshot = {
    ...snapshot,
    revision: 3,
    state: 'stopped',
    summary: { shown: 0, completed: 0, approved: 0, cancelled: 0, uncertain: 0 },
  }

  for (const next of [{ ...owner, conversationId: 'another' }, null]) {
    writes.length = 0
    where = owner
    read({ sender, senderFrame: sender.mainFrame })
    read({ sender: other, senderFrame: other.mainFrame })
    publish(snapshot)
    assert.deepEqual(writes, [snapshot])
    where = next
    if (next) publish({ ...snapshot, revision: 2 })
    assert.equal(writes.length, 1, 'the work of a conversation it left stays there')
    publish(stopped)
    assert.deepEqual(writes, [snapshot, stopped], 'once, and never to a page that did not show it')
  }
  dispose()
})

test('preload refuses subframes and drops unrecognized data in push and invoke replies', async () => {
  const emitter = Object.assign(new EventEmitter(), {
    invoke: async (method: string) =>
      method === SKYBERGA_IPC.command
        ? { ok: true, snapshot: { ...snapshot, token: 'private' } }
        : { ...snapshot, apiKey: 'private' },
  })

  assert.equal(createSkybergaBridge(emitter, false), null)
  const bridge = createSkybergaBridge(emitter, true)!
  const received: SessionSnapshot[] = []
  const off = bridge.onSnapshot((value) => received.push(value))

  assert.equal(await bridge.getSnapshot(), null)
  assert.deepEqual(await bridge.command({ type: 'start', conversationId: 'chat' }), {
    ok: false,
    error: 'comm_error',
  })
  emitter.emit(SKYBERGA_IPC.snapshot, {}, { ...snapshot, args: {} })
  emitter.emit(SKYBERGA_IPC.snapshot, {}, snapshot)
  off()
  emitter.emit(SKYBERGA_IPC.snapshot, {}, snapshot)
  assert.deepEqual(received, [snapshot])
})

class HudPanelFixture extends EventEmitter {
  readonly movements: unknown[] = []
  readonly forwarding: unknown[] = []
  readonly webContents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler() {},
    isDestroyed: () => false,
    sendInputEvent: (event: unknown) => this.movements.push(event),
  })
  bounds: Rectangle = { x: 0, y: 0, width: 10, height: 10 }
  readonly resizes: { bounds: Rectangle; animate: boolean | undefined }[] = []
  focusCalls = 0
  showInactiveCalls = 0
  visible = false
  focused = false
  protected = false
  focusable = true
  destroyed = false
  workspaceOptions: unknown
  readonly config: BrowserWindowConstructorOptions
  constructor(options: BrowserWindowConstructorOptions) {
    super()
    this.config = options
  }
  async loadFile() {}
  setFocusable(value: boolean) {
    this.focusable = value
  }
  isFocusable() {
    return this.focusable
  }
  setIgnoreMouseEvents(ignore: boolean, options: { forward: boolean }) {
    this.forwarding.push([ignore, options.forward])
  }
  setContentProtection(value: boolean) {
    this.protected = value
  }
  setVisibleOnAllWorkspaces(visible: boolean, options: unknown) {
    this.workspaceOptions = [visible, options]
  }
  showInactive() {
    this.showInactiveCalls++
    this.visible = true
  }
  focus() {
    this.focusCalls++
    this.focused = this.focusable
  }
  blur() {
    this.focused = false
  }
  isDestroyed() {
    return this.destroyed
  }
  destroy() {
    this.destroyed = true
    this.emit('closed')
  }
  setAlwaysOnTop() {}
  setSkipTaskbar() {}
  isVisible() {
    return this.visible
  }
  isFocused() {
    return this.focused
  }
  getMediaSourceId() {
    return 'window:9:0'
  }
  getBounds() {
    return this.bounds
  }
  setBounds(bounds: Rectangle, animate?: boolean) {
    this.resizes.push({ bounds, animate })
    this.bounds = bounds
  }
}

test('HUD opens in the language picked in the app', () => {
  setActiveLocale('pt-BR')
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope() {},
    cursor: () => ({ x: 2, y: 3 }),
  })

  setActiveLocale('en')
  const { config } = hud.win as unknown as HudPanelFixture

  assert.ok(config.webPreferences?.additionalArguments?.includes('--mexerica-locale=pt-BR'))
  hud.win.destroy()
})

test('on Windows the bar gives the keyboard back to the app under it, once each time it had it', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  let given = 0

  try {
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
    const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
      document: '/app/hud.html',
      preload: '/app/preload.js',
      onInputScope() {},
      cursor: () => ({ x: 2, y: 3 }),
      bar: {
        screens: () => assert.fail('no size came from the page yet'),
        cursor: () => ({ x: 0, y: 0 }),
        spots: {} as never,
        platform: 'win32',
        giveKeyboardBack: () => given++,
      },
    })
    const panel = hud.win as unknown as HudPanelFixture

    panel.focusable = false
    hud.show()
    assert.equal(given, 0, 'a bar that never had it takes it from nobody')
    hud.setFocus('composer')
    hud.setFocus('passive')
    panel.emit('blur')
    assert.equal(given, 1)
    hud.setFocus('composer')
    panel.emit('blur')
    assert.equal(given, 2)
    assert.equal(panel.focusable, false)
    hud.win.destroy()
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})

test('on the Mac the bar lets the keyboard go without leaving the screen with its question', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  let given = 0
  let lost = 0

  try {
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
      document: '/app/hud.html',
      preload: '/app/preload.js',
      onInputScope() {},
      onUnavailable: () => lost++,
      cursor: () => ({ x: 2, y: 3 }),
      bar: {
        screens: () => assert.fail('no size came from the page yet'),
        cursor: () => ({ x: 0, y: 0 }),
        spots: {} as never,
        platform: 'darwin',
        giveKeyboardBack: () => {
          given++
          panel.focused = false
        },
      },
    })
    const panel = hud.win as unknown as HudPanelFixture

    // What Electron does on the Mac: the window goes for an instant.
    panel.blur = () => void panel.emit('hide')
    hud.show()
    assert.equal(given, 0, 'a bar that never had it gives nothing back')
    hud.setFocus('composer')
    hud.setFocus('passive')
    panel.emit('blur')
    assert.equal(given, 1)
    assert.equal(lost, 0)
    assert.equal(panel.focusable, false)
    hud.win.destroy()
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})

test('the keyboard comes back to who was writing when a step of Skyberga took it, and not when they left', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  try {
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    for (const { hers, gives } of [
      { hers: true, gives: true },
      { hers: true, gives: false },
      { hers: false, gives: true },
      { hers: null, gives: true },
    ]) {
      let asked = 0
      let told: boolean | undefined
      const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
        document: '/app/hud.html',
        preload: '/app/preload.js',
        onInputScope(scope) {
          told = scope?.keyboard
        },
        tookKeyboard: () => {
          asked++

          return hers === null ? null : Promise.resolve(hers)
        },
        cursor: () => ({ x: 2, y: 3 }),
        bar: {
          screens: () => assert.fail('no size came from the page yet'),
          cursor: () => ({ x: 0, y: 0 }),
          spots: {} as never,
          platform: 'darwin',
          giveKeyboardBack: () => {
            panel.focused = false
          },
        },
      })
      const panel = hud.win as unknown as HudPanelFixture
      const lose = async () => {
        panel.focused = false
        panel.emit('blur')
        back = panel.focused
        await setImmediate()
      }
      let back = false

      hud.show()
      await lose()
      assert.equal(asked, 0, 'nobody was writing')
      hud.setFocus('composer')
      assert.equal(told, true)
      if (!gives) panel.focus = () => {}
      await lose()
      assert.equal(asked, 1)
      assert.equal(back, hers !== null && gives, 'back before anybody answers who took it')
      assert.equal(panel.focused, hers === true && gives)
      assert.equal(panel.focusable, hers === true && gives)
      assert.equal(told, panel.focused, 'the guard knows who has the keyboard')
      if (gives) hud.setFocus('composer')
      hud.setFocus('passive')
      await lose()
      assert.equal(asked, 1, 'the person was done with the box')
      hud.win.destroy()
    }
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})

test('HUD stays passive until explicit focus, protects capture, and binds approval to a ticket', async () => {
  const scopes: unknown[] = []
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope: (scope) => scopes.push(scope),
    cursor: () => ({ x: 2, y: 3 }),
  })

  await hud.ready
  const panel = hud.win as unknown as HudPanelFixture

  hud.show()
  assert.equal(panel.config.type, 'panel')
  assert.equal(panel.config.transparent, true)
  assert.equal(panel.config.backgroundColor, '#00000000')
  assert.equal(panel.config.hasShadow, false)
  assert.equal(panel.protected, true)
  assert.equal(panel.focused, false)
  assert.equal(hud.captureExclusion(), 9)
  assert.deepEqual(panel.workspaceOptions, [true, { visibleOnFullScreen: true }])
  hud.setFocus('composer')
  assert.equal(hud.approvalFocused('a'), false)
  hud.setFocus('approval', 'a')
  assert.equal(hud.approvalFocused('a'), true)
  assert.equal(hud.approvalFocused('b'), false)
  assert.equal((scopes.at(-1) as { keyboard: boolean }).keyboard, true)
  panel.emit('blur')
  assert.equal(hud.approvalFocused('a'), false)
  hud.setClickThrough(true)
  assert.deepEqual(panel.forwarding.at(-1), [true, true])
  assert.deepEqual(panel.movements, [{ type: 'mouseMove', x: 2, y: 3 }])
  assert.equal(scopes.at(-1), null)
  panel.visible = false
  panel.emit('hide')
  assert.deepEqual(panel.forwarding.at(-1), [true, false])
  hud.setClickThrough(false)
  assert.deepEqual(panel.forwarding.at(-1), [false, false])
  panel.emit('closed')
})

test('a bar that broke or stopped answering no longer counts as seen, and a broken one closes', async () => {
  const screen = { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 } }
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope: () => {},
    bar: {
      screens: () => [{ ...screen, workArea: screen.bounds, internal: false }] as never,
      cursor: () => ({ x: 2, y: 3 }),
      spots: { get: () => null, set: () => {} } as never,
      platform: 'darwin',
      giveKeyboardBack: () => {},
    },
  })

  await hud.ready
  const panel = hud.win as unknown as HudPanelFixture
  let closed = 0

  panel.on('closed', () => closed++)
  hud.show()
  assert.equal(hud.shown(), true)
  panel.emit('unresponsive')
  assert.equal(hud.shown(), false)
  panel.emit('responsive')
  assert.equal(hud.shown(), true)
  panel.webContents.emit('render-process-gone')
  assert.equal(closed, 1)
  assert.equal(hud.shown(), false)
})

for (const sized of [true, false])
  test(`the bar is ready at the top of the screen, ${sized ? 'with' : 'and not hidden for long without'} its size`, async (t) => {
    const bounds = { x: 0, y: 0, width: 1440, height: 900 }
    const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
      document: '/app/hud.html',
      preload: '/app/preload.js',
      onInputScope: () => {},
      cursor: () => ({ x: 2, y: 3 }),
      bar: {
        screens: () => [{ bounds, workArea: bounds, internal: false, label: '' }],
        cursor: () => ({ x: 2, y: 3 }),
        spots: { get: () => null, set: () => {} },
        platform: 'darwin',
        giveKeyboardBack: () => {},
      },
    })
    const panel = hud.win as unknown as HudPanelFixture
    const middle = { x: 510, y: 355, width: 420, height: 190 }
    let ready = false

    t.after(() => hud.win.destroy())
    panel.bounds = middle
    void hud.ready.then(() => {
      ready = true
    })
    await setImmediate()
    assert.equal(ready, false, 'still where the window was born')
    if (sized) hud.resizeContent({ width: 195, height: 36 })
    await hud.ready
    assert.deepEqual(
      panel.bounds,
      sized ? { x: 520, y: 6, width: 400, height: 54 } : { ...middle, y: 6 },
    )
  })

test('the guard hears where the pill is, not of the empty part of its window', async (t) => {
  const bounds = { x: 0, y: 0, width: 1440, height: 900 }
  const scopes: { bounds: Rectangle }[] = []
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope: (scope) => scope && scopes.push(scope),
    bar: {
      screens: () => [{ bounds, workArea: bounds, internal: false, label: '' }],
      cursor: () => ({ x: 2, y: 3 }),
      spots: { get: () => null, set: () => {} },
      platform: 'darwin',
      giveKeyboardBack: () => {},
    },
  })

  t.after(() => hud.win.destroy())
  hud.resizeContent({ width: 200, height: 36 })
  await hud.ready
  hud.show()
  assert.deepEqual(hud.win.getBounds(), { x: 520, y: 6, width: 400, height: 54 })
  assert.deepEqual(scopes.at(-1)?.bounds, { x: 620, y: 6, width: 200, height: 36 })
  hud.resizeContent({ width: 120, height: 36 })
  assert.deepEqual(scopes.at(-1)?.bounds, { x: 660, y: 6, width: 120, height: 36 })
})

test('HUD expands for content inside the current work area without taking focus', async () => {
  const scopes: unknown[] = []
  const displayLookups: Rectangle[] = []
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope: (scope) => scopes.push(scope),
    workArea: (bounds) => {
      displayLookups.push(bounds)

      return { x: 100, y: 50, width: 800, height: 700 }
    },
  })

  await hud.ready
  const panel = hud.win as unknown as HudPanelFixture
  const original = { x: 540, y: 550, width: 320, height: 190 }

  panel.bounds = original
  hud.show()

  hud.resizeContent({ width: 450, height: 510 })

  const bounds = { x: 450, y: 240, width: 450, height: 510 }

  assert.deepEqual(displayLookups, [original])
  assert.deepEqual(panel.resizes, [{ bounds, animate: false }])
  assert.deepEqual(scopes.at(-1), { windowId: 9, bounds, keyboard: false })
  assert.equal(panel.focusable, false)
  assert.equal(panel.focused, false)
  assert.equal(panel.focusCalls, 0)
  assert.equal(panel.showInactiveCalls, 1)
})

test('HUD bounds honor the work area and ignore invalid dimensions', async () => {
  const scopes: unknown[] = []
  let area = { x: 100, y: 50, width: 800, height: 700 }
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope: (scope) => scopes.push(scope),
    workArea: () => area,
  })

  await hud.ready
  const panel = hud.win as unknown as HudPanelFixture

  for (const invalid of [NaN, Infinity, -1, 0]) {
    hud.resizeContent({ width: invalid, height: 500 })
    hud.resizeContent({ width: 400, height: invalid })
  }
  assert.deepEqual(panel.resizes, [])
  assert.deepEqual(scopes, [])

  hud.resizeContent({ width: 1000, height: 1000 })
  assert.deepEqual(panel.bounds, { x: 100, y: 50, width: 480, height: 684 })
  hud.resizeContent({ width: 1, height: 1 })
  assert.deepEqual(panel.bounds, { x: 100, y: 50, width: 320, height: 120 })
  hud.resizeContent({ width: 1, height: 1 })
  assert.equal(panel.resizes.length, 2)

  area = { x: -308, y: 24, width: 308, height: 110 }
  hud.resizeContent({ width: 1000, height: 1000 })
  assert.deepEqual(panel.bounds, { x: -292, y: 40, width: 292, height: 94 })
})

test('HUD resize immediately refreshes forwarding and input scope in click-through mode', async (t) => {
  const scopes: unknown[] = []
  const hud = createSkybergaHudWindow(HudPanelFixture as unknown as typeof BrowserWindow, {
    document: '/app/hud.html',
    preload: '/app/preload.js',
    onInputScope: (scope) => scopes.push(scope),
    cursor: () => ({ x: 490, y: 400 }),
    workArea: () => ({ x: 0, y: 0, width: 1000, height: 900 }),
  })

  await hud.ready
  const panel = hud.win as unknown as HudPanelFixture

  t.after(() => panel.emit('closed'))
  panel.bounds = { x: 110, y: 90, width: 320, height: 190 }
  hud.show()
  hud.setClickThrough(true)
  assert.deepEqual(panel.forwarding.at(-1), [true, false])
  assert.deepEqual(panel.movements, [])
  scopes.length = 0

  hud.resizeContent({ width: 450, height: 420 })
  assert.deepEqual(panel.forwarding.at(-1), [true, true])
  assert.deepEqual(panel.movements, [{ type: 'mouseMove', x: 380, y: 310 }])
  assert.deepEqual(scopes, [null])

  hud.resizeContent({ width: 320, height: 190 })
  assert.deepEqual(panel.forwarding.at(-1), [true, false])
  assert.equal(panel.movements.length, 1)
  assert.deepEqual(scopes, [null, null])
})

test('point channels authenticate the frame and validate both commands and replies in preload', async () => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const frame = { url: 'file:///skyberga-hud.html' }
  const sender = Object.assign(new EventEmitter(), { mainFrame: frame, isDestroyed: () => false })
  let malformed = false
  let invoked = 0
  const controller = {
    subscribe: () => () => {},
    pointPins: async (_who: unknown, _value: PointPinCommand, authorized: () => boolean) => {
      assert.equal(authorized(), true)

      return { ok: true, snapshot }
    },
    pointReply: async (_who: unknown, command: PointReplyCommand, authorized: () => boolean) => {
      assert.equal(authorized(), true)

      return { ...command, replyId: malformed ? 'other-reply' : command.replyId, ok: true }
    },
  } as unknown as SkybergaSessionController
  const ipc = {
    handle: (name: string, handler: (...args: unknown[]) => unknown) => handlers.set(name, handler),
    removeHandler: (name: string) => handlers.delete(name),
  } as unknown as IpcMain
  const dispose = registerSkybergaIpc(ipc, controller, () => ({
    url: 'file:///skyberga-hud.html',
    owner: () => owner,
    approvalFocused: () => false,
  }))
  const invoke = async (name: string, value: unknown) => {
    invoked++

    return handlers.get(name)?.({ sender, senderFrame: frame }, value)
  }
  const preload = Object.assign(new EventEmitter(), { invoke })
  const api = createSkybergaPreloadApi(preload, true)!
  const scope = { sessionId: 'session', generation: 1 }
  const add = { ...scope, type: 'addAxPin' } as const
  const copy = { ...scope, action: 'copy', replyId: 'r' } as const

  assert.deepEqual(
    await handlers.get(SKYBERGA_POINT_IPC.pins)?.({ sender, senderFrame: { ...frame } }, add),
    { ok: false, error: 'policy_denied' },
  )
  assert.deepEqual(
    await handlers.get(SKYBERGA_POINT_IPC.reply)?.({ sender, senderFrame: { ...frame } }, copy),
    { ...copy, ok: false, reason: 'policy_denied' },
  )
  assert.deepEqual(await api.point.pins({ ...add, cropRef: 'crop-forged' } as PointPinCommand), {
    ok: false,
    error: 'invalid_command',
  })
  await assert.rejects(api.point.reply({ ...copy, text: 'forged' } as PointReplyCommand), TypeError)
  assert.equal(invoked, 0)
  assert.deepEqual(await api.point.pins(add), { ok: true, snapshot })
  assert.deepEqual(await api.point.reply(copy), { ...copy, ok: true })
  malformed = true
  assert.deepEqual(await api.point.reply(copy), { ...copy, ok: false, reason: 'comm_error' })
  assert.equal(createSkybergaPreloadApi(preload, false), null)
  dispose()
  assert.equal(handlers.size, 0)
})
