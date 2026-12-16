import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { LocalRuntimeControllerDeps } from './controller-types.ts'
import type { SocketLike } from './tunnel-client.ts'
import type { TestContext } from 'node:test'

let deps: LocalRuntimeControllerDeps
const sample = {
  sampledAt: '2026-10-22T00:00:00Z',
  cpuPercent: 25,
  memory: { used: 1, total: 2 },
  disk: { used: 1, total: 3 },
}
let samples = 0
const quota = {
  version: 1,
  readings: [{ provider: 'opencode', fetchedAt: '2026-10-22T00:00:00Z' }],
}
const noop = () => {}

// Load the actual Desktop entry point, replacing OS/app boundaries. The tunnel
// and its metrics lease stay real so omitting the sampler reproduces the bug.
/* eslint-disable @typescript-eslint/no-extraneous-class -- Constructor-only mocks for Desktop startup. */
const boundaries: Record<string, Record<string, unknown>> = {
  electron: {
    app: {
      getPath: () => '/tmp',
      getAppPath: () => '/tmp',
      getVersion: () => '0.0.0',
      isPackaged: false,
    },
    BrowserWindow: {},
    powerMonitor: {},
    shell: {},
  },
  '../../agent/dock-terminal.ts': { createDockTerminalStream: noop },
  '../../agent/http.ts': { callJson: noop },
  '../../agent/local-exec.ts': { logLocalTool: noop },
  '../../api-endpoint.ts': {
    apiUrl: () => 'https://example.test',
    deviceRegistrationAllowed: () => true,
  },
  '../../auth-session.ts': {
    authSession: {
      context: () => ({ api: 'https://example.test', token: 'test-token', userId: 'u1' }),
    },
  },
  '../../auth-status.ts': { unverifiedTokenSubject: noop },
  '../../client-version.ts': { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
  '../../shell-env.ts': { resolveShellEnv: noop },
  '../../vault/computer.ts': { sharedWithComputer: noop, sharedItem: noop },
  '../../project-memory/service.ts': { projectPromptMemory: noop },
  '../app-paths.ts': { leftAloneDir: null },
  // Electron's side of the automatic update switch (Settings > Updates).
  '../auto-update-electron.ts': {
    readAutoInstall: () => ({ enabled: true }),
    writeAutoInstall: (value: { enabled: boolean }) => value,
  },
  '../device-controller.ts': {
    // The socket a test installs as the global one.
    dialDeviceTunnel: (url: string) => new WebSocket(url),
    syncDeviceRegistration: noop,
  },
  '../device-identity.ts': {
    readDeviceIdentity: () => ({ deviceId: 'test-device' }),
    thisMachineDeviceIds: () => ['test-device'],
  },
  '../device-metrics.ts': {
    readDeviceMetrics: async () => {
      samples += 1

      return sample
    },
    readHostMemoryPercent: async () => 50,
  },
  '../env.ts': { isDev: false },
  '../../mexerica/engine-updates-electron.ts': {
    startEngineUpdates: noop,
    stopEngineUpdates: noop,
  },
  '../updater.ts': {
    getUpdaterState: () => ({ kind: 'idle' }),
    installUpdate: noop,
    readyUpdate: () => null,
    watchUpdater: noop,
  },
  './agent-cli.ts': {
    LOCAL_AGENT_PROVIDERS: [],
    findAgentCli: noop,
    probeAgentCli: noop,
  },
  './agent-cli-usage.ts': { readAgentUsage: noop },
  './agent-home.ts': { prepareAgentHome: noop },
  './agent-login.ts': { LocalAgentLogin: class {}, runLoginWrapper: async () => 'signedOut' },
  './attachment-stream.ts': { localFileConnectors: () => ({}) },
  './browser-streams.ts': { browserStreams: {} },
  './cli-cache.ts': { readCliCache: noop, writeCliCache: noop },
  './config.ts': { agentCliEnv: noop, agentEnv: noop, readBundle: noop },
  './controller.ts': {
    LocalRuntimeController: class {
      constructor(value: LocalRuntimeControllerDeps) {
        deps = value
      }
    },
  },
  './cua-stream.ts': { localToolStreams: () => ({}) },
  './dev-bundle.ts': { watchDevBundle: noop },
  './mac-screen-app.ts': {
    askAccessibility: () => {},
    // Like mac-screen.ts on a computer with its own screen: spread last, its status wraps the one it is given.
    macScreenApp: () => ({
      deps: (status: () => object) => ({ status: () => ({ ...status(), ownScreen: true }) }),
      accessDeps: (tunnel: object) => ({ ...tunnel }),
    }),
  },
  '../mexerica/openrouter-usage-sampler.ts': {
    createOpenRouterSampler: () => ({
      report: () => quota,
      changed: () => Promise.resolve(),
      refresh: () => Promise.resolve(),
      stop: noop,
    }),
  },
  './bundled-model-probe.ts': { bundledModelProbe: () => noop },
  './openab-process.ts': { OpenabProcess: class {} },
  './sleep-prevention-electron.ts': {},
}

for (const [name, namedExports] of Object.entries(boundaries)) mock.module(name, { namedExports })
/* eslint-enable @typescript-eslint/no-extraneous-class */
await import('./index.ts')

type Frame = {
  t: string
  status?: { localMetrics?: boolean; ownScreen?: boolean; openRouterQuota?: unknown }
  metrics?: typeof sample
}

/** The real tunnel on a fake socket: what it sends lands in the returned frames. */
function connectTunnel(t: TestContext) {
  const frames: Frame[] = []
  const listeners = new Map<string, (event: { data?: string }) => void>()

  class Socket implements SocketLike {
    readyState = 1
    send(raw: string) {
      frames.push(JSON.parse(raw))
    }
    close() {
      this.readyState = 3
    }
    addEventListener(name: string, listener: (event: { data?: string }) => void) {
      listeners.set(name, listener)
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')

  Object.defineProperty(globalThis, 'WebSocket', { value: Socket, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'WebSocket', original)
    else Reflect.deleteProperty(globalThis, 'WebSocket')
  })
  const tunnel = deps.createTunnel(
    () => null,
    () => ({ agents: {} }),
    noop,
    async () => ({}),
  )

  t.after(() => tunnel.stop())
  tunnel.start()
  listeners.get('open')?.({})

  return frames
}

test('Desktop advertises metrics and sends them as soon as it connects', async (t) => {
  const frames = connectTunnel(t)

  assert.equal(frames.find((frame) => frame.t === 'status')?.status?.localMetrics, true)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(samples, 1)
  assert.deepEqual(frames.find((frame) => frame.t === 'metrics')?.metrics, sample)
})

// The screen's deps are spread after the tunnel's status and wrap it: they must wrap the
// quota-aware one, or a Mac, Windows or X11 computer never reports its OpenRouter keys.
test('A computer with its own screen still reports its OpenRouter quota', (t) => {
  const status = connectTunnel(t).find((frame) => frame.t === 'status')?.status

  assert.equal(status?.ownScreen, true)
  assert.deepEqual(status?.openRouterQuota, quota)
})
