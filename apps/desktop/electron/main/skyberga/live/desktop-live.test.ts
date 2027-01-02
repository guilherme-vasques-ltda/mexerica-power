// The wiring of Live to the window in front: the real desktop-live, controller, gate and picture,
// with a helper, a provider and a microphone made up here (MEP-1926).
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mock, test } from 'node:test'

import { createAddressed } from '../../mexerica/skyberga/addressed.ts'
import { createLiveCapture } from '../../mexerica/skyberga/capture-adapter.ts'
import { SafetyGate } from '../../mexerica/skyberga/safety-gate.ts'

import type { spawn } from 'node:child_process'

const at = (path: string) => new URL(path, import.meta.url).href
const stub = (path: string, namedExports: Record<string, unknown>) =>
  mock.module(at(path), { namedExports })

type Live = ReturnType<typeof import('./live-controller.ts').createLiveController>
type Events = { audio: (packet: Uint8Array) => void }
let live: Live
let microphone: Events
let sent: string[] = []
let grey = 0

mock.module('electron', {
  namedExports: {
    systemPreferences: {},
    powerMonitor: new EventEmitter(),
    nativeImage: {
      createFromBuffer: (bytes: Buffer) => {
        grey = 255 - grey
        const grid = Buffer.alloc(256 * 160 * 4, grey)
        const image = {
          getSize: () => ({ width: 800, height: 600 }),
          isEmpty: () => false,
          resize: () => image,
          toBitmap: () => grid,
          toJPEG: () => Buffer.from(bytes.subarray(8)),
        }

        return image
      },
    },
  },
})
stub('../../../auth-session.ts', { authSession: { context: () => ({}) } })
stub('../../i18n.ts', { activeLocaleCode: () => 'en' })
stub('./live-audio.ts', {
  LiveAudioFault: class extends Error {},
  nativeLiveAudio: () => null,
  withMicrophonePermission: () => async (_signal: unknown, events: Events) => {
    microphone = events

    return { play: () => true, async interrupt() {}, mute() {}, close() {} }
  },
})
stub('./live-provider.ts', {
  sameLiveAccount: () => false,
  createLiveProvider: () => async () => ({
    audio: () => true,
    frame: (picture: Uint8Array) => {
      sent.push(Buffer.from(picture).toString())

      return true
    },
    mute() {},
    interrupt() {},
    close() {},
  }),
})
stub('./live-indicator-tray.ts', {
  installLiveIndicator: (value: Live) => {
    live = value

    return () => {}
  },
})
stub('./live-ipc.ts', { registerLiveIpc: () => () => {} })
stub('./desktop-voice-vault.ts', { desktopVoiceVault: () => ({ connect: null, dispose() {} }) })
stub('./desktop-live-key.ts', { desktopLiveKeyPrompt: () => null })
stub('./live-point.ts', { createLivePoint: () => ({ forget() {}, dispose() {} }) })
stub('../../local-runtime/mac-screen.ts', { screenHost: () => '/helper' })
stub('../../local-runtime/screen-permission-probe.ts', { screenPermission: async () => true })
stub('../../mexerica/skyberga/session-link.ts', { desktopRequest: () => null })
stub('../../mexerica/skyberga/live-actions.ts', {
  liveDirectFor: () => null,
  liveDirectDeps: () => null,
})
stub('../../mexerica/skyberga/behind.ts', { createBehind: () => ({}) })
const { registerDesktopLive } = await import('./desktop-live.ts')

const front = (appName: string, windowId: number, more = {}) => ({
  appPid: windowId * 100,
  windowId,
  appName,
  bundleId: 'com.example.' + appName.toLowerCase(),
  windowTitle: appName,
  identity: appName,
  startTime: '1:1',
  focused: true,
  category: 'ordinary' as const,
  windowFrame: { x: 0, y: 0, width: 800, height: 600 },
  ...more,
})
const editor = front('Editor', 1)
const vault = front('1Password', 2, { bundleId: 'com.1password.1password' })
const grant = {
  sessionId: '5b1ac0f6-7a1e-4a53-9d2b-0a4a2a1f0001',
  generation: 1,
  deviceId: 'device',
  userId: 'user',
  conversationId: 'conversation',
  mode: 'show',
} as const
const config = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: true,
  maxFps: 1,
} as const
const scope = { sessionId: grant.sessionId, generation: grant.generation }

/** `glanced` is what the watch says; `found` is what a look of the picture finds. */
function setup(t: { after: (done: () => void) => void }) {
  const desk = { glanced: editor, found: editor, own: 0 }
  const health = { tapActive: true, secureInput: false, human: false }
  const gate = new SafetyGate({
    enabled: () => true,
    currentGrant: () => grant,
    health: () => health,
    surface: () => assert.fail('Live must not hold the process to look'),
    browserAllowed: () => false,
    hadSurfaceRead: () => false,
    consumeExecApproval: () => false,
  })
  const look = async () => ({ ...desk.found })
  const input: { event?: (event: object, reason?: string) => void } = {}
  const person = { started: true }
  const link = { up: true, told: 0 }
  const core = {
    runtime: {
      checkSight: gate.capture.bind(gate),
      guard: { health: () => health, live: async () => true },
      sightBlocked: () => false,
    },
    driver: { glance: () => desk.glanced, look },
    controller: {
      grant: () => grant,
      snapshot: () => ({ state: 'idle' }),
      subscribe: () => () => {},
      signalFor: () => null,
      personStarted: () => person.started,
      revokeOnDisconnect: () => link.told++,
    },
    addressed: createAddressed(),
    connected: () => link.up,
    hold: { current: () => null, subscribe: () => () => {} },
    purchase: { mayPay: () => false },
    liveCapture: createLiveCapture({
      executable: '/helper',
      excludedWindows: () => [],
      look,
      launch: (() => {
        const child = Object.assign(new EventEmitter(), {
          stdin: new PassThrough(),
          stdout: new PassThrough(),
          kill() {},
        })

        setImmediate(() => {
          child.stdout.write(
            Buffer.concat([
              Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
              Buffer.from(desk.found.appName),
            ]),
          )
          child.emit('close', 0)
        })

        return child
      }) as unknown as typeof spawn,
    }),
    visible: (sample: typeof editor) => (sample.windowId === desk.own ? null : sample),
    screenAllowed: () => true,
    appsAllowed: () => true,
    keychain: { get: () => null },
    values: () => ({ enabled: true, liveConsent: true, liveConfig: config, liveCapCents: 1000 }),
    liveInput: input,
    root: '/helper',
  }

  sent = []
  registerDesktopLive(
    core as never,
    () => undefined,
    () => undefined,
    null as never,
    () => assert.fail('a window check does not send a request'),
  )
  live.sync(scope)
  t.after(() => live.dispose())

  return {
    desk,
    input,
    link,
    person,
    start: () => live.command({ ...scope, type: 'startLive', config }),
    paused: () => {
      microphone.audio(new Uint8Array(320))

      return live.snapshot()?.broadcast.pausedReason ?? null
    },
  }
}
const pictures = () => new Promise((resolve) => setTimeout(resolve, 1_300))

test('Live sends the picture of an ordinary window and pauses at once for a protected one', async (t) => {
  const { desk, start, paused } = setup(t)

  assert.equal((await start()).ok, true)
  assert.equal(paused(), null)
  await pictures()
  assert.ok(sent.length > 0)
  assert.ok(sent.every((name) => name === 'Editor'))
  desk.glanced = vault
  assert.equal(paused(), 'protected_app')
})

test('Live that sees the lost connection first has the session pause for it', async (t) => {
  const { link, start, paused } = setup(t)

  assert.equal((await start()).ok, true)
  link.up = false
  assert.equal(paused(), 'provider_disconnected')
  assert.equal(link.told, 1)
})

test('Live does not start in front of a protected app', async (t) => {
  const { desk, start } = setup(t)

  desk.glanced = vault
  assert.equal((await start()).ok, false)
})

test('a picture is judged by its own look, whatever the watch says', async (t) => {
  const { desk, start, paused } = setup(t)

  desk.found = vault
  assert.equal((await start()).ok, true)
  await pictures()
  assert.equal(paused(), null)
  assert.deepEqual(sent, [])
})

test('a window of Mexerica in front is never pictured, and Live goes on', async (t) => {
  const { desk, start, paused } = setup(t)

  desk.own = editor.windowId
  assert.equal((await start()).ok, true)
  await pictures()
  assert.equal(paused(), null)
  assert.deepEqual(sent, [])
})

test('the main window of Mexerica in front neither stops Live from starting nor pauses it', async (t) => {
  const { desk, start, paused } = setup(t)
  const main = front('Mexerica', 3, { bundleId: 'computer.mexerica.desktop' })

  desk.glanced = main
  desk.found = main
  assert.equal((await start()).ok, true)
  await pictures()
  assert.equal(paused(), null)
  assert.deepEqual(sent, [])
  desk.glanced = vault
  assert.equal(paused(), 'protected_app')
})

test('a key or a click of the person cuts the step alone and never interrupts Live', async (t) => {
  const { input, person, start } = setup(t)
  const takeover = { ...scope, timestamp: 1, type: 'takeover', source: 'eventTap' }

  assert.equal((await start()).ok, true)
  const interrupt = t.mock.method(live, 'interrupt', async () => {})

  for (const reason of ['keyboard', 'mouse']) input.event!(takeover, reason)
  assert.equal(interrupt.mock.callCount(), 0)
  input.event!(takeover, 'pointing')
  assert.equal(interrupt.mock.callCount(), 1)
  input.event!({ ...takeover, type: 'escape' })
  assert.equal(interrupt.mock.callCount(), 2)
  person.started = false
  input.event!(takeover, 'keyboard')
  assert.equal(interrupt.mock.callCount(), 3)
})
