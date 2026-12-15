// The setup window of a login's one-time code against every agent stream that sees the screen or
// drives the app's browser (MEP-804), on the real tunnel client, local browser and browser view
// streams: two conversations with calls running before the window opens, new calls while it is
// open, and the credential store they never reach.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

/** The setup windows main opened, with what they were opened with. */
const windows: FakeWindow[] = []
let nextContents = 100

class FakeContents extends EventEmitter {
  readonly id = nextContents++
  url = ''
  readonly session = {
    setPermissionRequestHandler: () => undefined,
    setPermissionCheckHandler: () => undefined,
    on: () => undefined,
  }
  setWindowOpenHandler = () => undefined
  closeDevTools = () => undefined
  loadURL = async (url: string) => {
    this.url = url
  }
}

class FakeWindow extends EventEmitter {
  readonly webContents = new FakeContents()
  protectedFromCapture = false
  destroyed = false
  readonly options: { webPreferences: Record<string, unknown> }
  constructor(options: { webPreferences: Record<string, unknown> }) {
    super()
    this.options = options
    windows.push(this)
  }
  setContentProtection(on: boolean) {
    this.protectedFromCapture = on
  }
  setMenuBarVisibility = () => undefined
  isDestroyed = () => this.destroyed
  show = () => undefined
  destroy() {
    this.destroyed = true
    this.emit('closed')
  }
}

mock.module('electron', { namedExports: { BrowserWindow: FakeWindow } })
mock.module('../../main/i18n.ts', { namedExports: { t: (text: string) => text } })

const { RuntimeTunnelClient } = await import('../../main/local-runtime/tunnel-client.ts')
const { LocalBrowserStream } = await import('../../main/local-runtime/browser-stream.ts')
const { BrowserViewStream } = await import('../../main/local-runtime/browser-view.ts')
const { openSetupWindow } = await import('./setup-window.ts')
const { createSetups } = await import('./setup.ts')
const { createTotpStore } = await import('./store.ts')
const { captureHeld } = await import('./capture-guard.ts')

type Listener = (event: { data?: unknown; code?: number }) => void
type BrowserCall = Parameters<ConstructorParameters<typeof LocalBrowserStream>[0]>[0]

class FakeSocket {
  readyState = 0
  sent: string[] = []
  closed = false
  private listeners = new Map<string, Listener[]>()
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  emit(type: string, event: { data?: unknown; code?: number } = {}) {
    if (type === 'open') this.readyState = 1
    if (type === 'close') this.readyState = 3
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.emit('close', { code: 1000 })
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function agentSide() {
  const backends: FakeSocket[] = []
  /** Every call a browser stream ran, by conversation; each waits for `finish`. */
  const ran: { session: string; action: string }[] = []
  const pending: (() => void)[] = []
  const opened: string[] = []
  const local = (purpose: string) => () => {
    opened.push(purpose)
    const socket = new FakeSocket()

    queueMicrotask(() => socket.emit('open'))

    return socket
  }
  const client = new RuntimeTunnelClient({
    connectBackend: () => {
      const socket = new FakeSocket()

      backends.push(socket)

      return socket
    },
    connectRuntime: () => null,
    connectBrowser: () => {
      opened.push('browser')

      return new LocalBrowserStream(
        (call: BrowserCall) =>
          new Promise((resolve) => {
            ran.push({ session: call.session, action: call.action })
            pending.push(() =>
              resolve({ content: [{ type: 'text', text: `${call.action} done` }] }),
            )
          }),
      )
    },
    connectBrowserView: () => {
      opened.push('browserView')

      return new BrowserViewStream(async () => null)
    },
    connectCua: local('cua'),
    connectVnc: local('vnc'),
    connectTerminal: local('terminal'),
    status: () => ({ agents: {} }),
  })

  client.start()
  const backend = backends[0]!

  backend.emit('open')
  const frames = () =>
    backend.sent.map((raw) => JSON.parse(raw) as { t: string; s?: string; d?: string })
  const openStream = (s: string, purpose: string) =>
    backend.emit('message', { data: JSON.stringify({ t: 'open', s, purpose }) })
  const call = (
    s: string,
    session: string,
    action: string,
    extra: Record<string, unknown> = {},
  ) => {
    openStream(s, 'browser')
    backend.emit('message', {
      data: JSON.stringify({
        t: 'data',
        s,
        d: JSON.stringify({ t: 'call', team: 't1', session, action, ...extra }),
      }),
    })
  }
  const closedStreams = () =>
    frames()
      .filter((frame) => frame.t === 'close')
      .map((frame) => frame.s)
  const results = () =>
    frames().filter((frame) => frame.t === 'data' && frame.d?.includes('"result"'))

  return { client, ran, pending, opened, openStream, call, closedStreams, results }
}

/** A credential store that records every touch. */
function watchedKeychain() {
  const touched: string[] = []

  return {
    touched,
    keychain: {
      get: async (name: string) => {
        touched.push(`get ${name}`)

        return null
      },
      set: async (name: string) => {
        touched.push(`set ${name}`)
      },
      delete: async (name: string) => {
        touched.push(`delete ${name}`)
      },
    },
  }
}

const SESSION = {
  userId: 'u1',
  api: 'https://api.example',
  deviceId: 'd1',
  signal: new AbortController().signal,
}
const TARGET = { ...SESSION, id: 'e1', revision: 3 }

function openWindow() {
  const { touched, keychain } = watchedKeychain()
  const store = createTotpStore({
    secure: () => true,
    keychain,
    who: async () => ({ ...SESSION }),
    login: async () => ({ revision: 3, type: 'login' }),
    listIds: async () => ['e1'],
  })
  const outcome = openSetupWindow(createSetups({ store }), null, {
    target: TARGET,
    title: 'Example',
    origins: [],
  })

  return { touched, outcome, window: windows.at(-1)! }
}

test('opening the setup window ends every seeing stream of both conversations, calls in flight included', async () => {
  const agent = agentSide()

  // Before the person opens the window: conversation A runs a script, B records its tab, and a
  // phone watches a tab; Computer Use and the screen share run too; a terminal is open.
  agent.call('a1', 'conv-a', 'eval', { tab: 1, script: 'document.title' })
  agent.call('b1', 'conv-b', 'record_start', { tab: 2, video: true })
  agent.openStream('v1', 'browserView')
  agent.openStream('c1', 'cua')
  agent.openStream('n1', 'vnc')
  agent.openStream('t1', 'terminal')
  await flush()
  assert.deepEqual(agent.ran, [
    { session: 'conv-a', action: 'eval' },
    { session: 'conv-b', action: 'record_start' },
  ])

  const { touched, outcome, window } = openWindow()

  assert.equal(captureHeld(), true)
  assert.deepEqual(agent.closedStreams().sort(), ['a1', 'b1', 'c1', 'n1', 'v1'])
  // The calls in flight finish after the window opened: their results never reach the agent.
  for (const finish of agent.pending.splice(0)) finish()
  await flush()
  assert.deepEqual(agent.results(), [])
  // A terminal does not see the screen and stays.
  assert.ok(!agent.closedStreams().includes('t1'))

  // While it is open, nothing that sees or drives starts, from either conversation.
  const before = agent.opened.length

  for (const [s, session, action] of [
    ['a2', 'conv-a', 'screenshot'],
    ['a3', 'conv-a', 'eval'],
    ['b2', 'conv-b', 'record_stop'],
    ['b3', 'conv-b', 'fetch'],
    ['b4', 'conv-b', 'tabs'],
  ] as const)
    agent.call(s, session, action, { tab: window.webContents.id })
  agent.openStream('v2', 'browserView')
  agent.openStream('c2', 'cua')
  agent.openStream('n2', 'vnc')
  await flush()
  assert.equal(agent.opened.length, before)
  assert.equal(agent.ran.length, 2)
  for (const s of ['a2', 'a3', 'b2', 'b3', 'b4', 'v2', 'c2', 'n2'])
    assert.ok(agent.closedStreams().includes(s), s)

  // None of it touched the credential store.
  assert.deepEqual(touched, [])

  // The window: protected from capture where the OS allows it, isolated, no devtools.
  const prefs = window.options.webPreferences

  assert.equal(window.protectedFromCapture, true)
  assert.equal(prefs.devTools, false)
  assert.equal(prefs.sandbox, true)
  assert.equal(prefs.contextIsolation, true)
  assert.equal(prefs.nodeIntegration, false)
  assert.match(String(prefs.partition), /^vault-totp-setup-[\da-f-]{36}$/u)

  window.destroy()
  assert.equal(await outcome, 'cancelled')
  assert.equal(captureHeld(), false)
  // Once it is gone, the agent works again.
  agent.call('a4', 'conv-a', 'tabs')
  await flush()
  assert.equal(agent.ran.at(-1)?.action, 'tabs')
  agent.client.stop()
})

test('two setup windows hold the agent off until both are gone', async () => {
  const agent = agentSide()
  const first = openWindow()
  const second = openWindow()

  first.window.destroy()
  assert.equal(captureHeld(), true)
  agent.openStream('c1', 'cua')
  await flush()
  assert.ok(agent.closedStreams().includes('c1'))
  second.window.destroy()
  assert.equal(captureHeld(), false)
  agent.openStream('c2', 'cua')
  await flush()
  assert.ok(!agent.closedStreams().includes('c2'))
  await Promise.all([first.outcome, second.outcome])
  agent.client.stop()
})

test('a window that fails to set up is destroyed and releases the hold', async () => {
  const create = FakeWindow.prototype.setContentProtection

  FakeWindow.prototype.setContentProtection = () => {
    throw new Error('no window')
  }
  try {
    const { outcome, window } = openWindow()

    assert.equal(await outcome, 'cancelled')
    assert.equal(window.destroyed, true)
  } finally {
    FakeWindow.prototype.setContentProtection = create
  }
  assert.equal(captureHeld(), false)
})

test('a sign-out while the link is checked closes the window and releases the hold at once', async () => {
  const { touched, keychain } = watchedKeychain()
  const session = new AbortController()
  const target = { ...TARGET, signal: session.signal }
  let answerLogin: (() => void) | undefined
  const store = createTotpStore({
    secure: () => true,
    keychain,
    who: async () => ({ ...SESSION, signal: session.signal }),
    // The validation: the login, as the server has it, takes its time.
    login: () =>
      new Promise((resolve) => {
        answerLogin = () => resolve({ revision: 3, type: 'login' })
      }),
    listIds: async () => ['e1'],
  })
  const setups = createSetups({ store })
  let outcome: string | undefined
  const opened = openSetupWindow(setups, null, { target, title: 'Example', origins: [] }).then(
    (how) => {
      outcome = how
    },
  )
  const window = windows.at(-1)!

  await flush()
  const frame = { url: window.webContents.url }
  const saving = setups.save(
    { sender: { id: window.webContents.id, mainFrame: frame }, senderFrame: frame },
    window.options.webPreferences.additionalArguments
      ? String(window.options.webPreferences.additionalArguments).split('=')[1]
      : '',
    {
      totpUri: 'otpauth://totp/a?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      allowedDomains: ['https://a.example.com'],
    },
  )

  await flush()
  assert.ok(answerLogin, 'the validation is running')
  session.abort()
  // Before the validation answers: the window is gone and the agent may see the screen again.
  assert.equal(window.destroyed, true)
  assert.equal(captureHeld(), false)
  answerLogin()
  assert.deepEqual(await saving, { ok: false, code: 'denied' })
  await opened
  assert.equal(outcome, 'cancelled')
  assert.deepEqual(
    touched.filter((call) => !call.startsWith('get')),
    [],
  )
})
