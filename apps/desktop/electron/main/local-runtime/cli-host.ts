// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the WhatsApp bridge component adds its wiring */
// `nuphos agent`: local agents on Node beside the staged openab, without Electron.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { MEXERICA_ENGINE_ENABLED } from '../../../src/mexerica/availability.ts'
import { callJson, setTokenSource } from '../../agent/http.ts'
import { apiUrl } from '../../api-endpoint.ts'
import { dialBackend } from '../../backend-socket.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../client-version.ts'
import { botStorageHost } from '../../mexerica/bot-storage-host.ts'
import { availableRuntimeProgram, cliHostPaths } from '../../mexerica/cli-host-paths.ts'
import {
  defaultDeviceLabel,
  machineModel,
  parseDeviceIdentity,
  readMachineKey,
  stableDeviceId,
} from '../device-identity-core.ts'
import { readDeviceMetrics } from '../device-metrics.ts'
import { boxWorkerJoin, imageOnlyUpdates } from '../mexerica/engine/box-join.ts'
import { isBoxHostCredential, isBoxHostLaunch, runBoxHost } from '../mexerica/engine/vps-box.ts'
import { startVps } from '../mexerica/engine/vps.ts'

import { LOCAL_AGENT_PROVIDERS, probeAgentCli } from './agent-cli.ts'
import { readAgentUsage } from './agent-cli-usage.ts'
import { prepareAgentHome } from './agent-home.ts'
import { npmAgentUpdate } from './agent-update-request.ts'
import { withE2eStagedUpdate } from './app-update-request.ts'
import { localFileConnectors } from './attachment-stream.ts'
import { cliAutoUpdate } from './cli-auto-update.ts'
import { cliBrowser } from './cli-browser.ts'
import { readCliCache, writeCliCache } from './cli-cache.ts'
import { findBrowser } from './cli-chromium.ts'
import { whatsappBridgeStreams } from '../../mexerica/whatsapp-bridge-stream.ts'
import { cliSession, formatRuntimeSummary, hostOwner } from './cli-host-session.ts'
import { signInClaude } from './cli-sign-in.ts'
import { readBundle } from './config.ts'
import { stopAllComputerAccess } from './computer-access.ts'
import { LocalRuntimeController } from './controller.ts'
import { cuaInputCleanup } from './cua-host.ts'
import { cliAccess } from '../../mexerica/computer-access/tunnel.ts'
import {
  enableDesktopPool,
  desktopStatus,
  openDesktop,
  watchDesktops,
  withDesktopRequests,
} from './desktop-pool.ts'
import { deviceCredentialFor, exitRevoked, ownsMachine, tunnelUrlFor } from './device-credential.ts'
import { withHostProvider } from './host-provider.ts'
import { cliMacScreenHost, enableMacScreen, macScreenDeps } from './mac-screen.ts'
import { bundledModelProbe } from './bundled-model-probe.ts'
import { hostMemoryProtection } from './memory-protection.ts'
import { OpenabProcess } from './openab-process.ts'
import { RuntimeTunnelClient } from './tunnel-client.ts'
import { agentHostDeps } from './vault-token.ts'
import { VncStream } from './vnc-stream.ts'
import { brandText } from '../../../src/mexerica/brand.ts'

import type { DeviceIdentity } from '../device-identity-core.ts'
import type { Instances } from './app-update-request.ts'
import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

const { bundleRoot, dataDir } = cliHostPaths(process.argv[1])
const cli = process.argv[2]
const vaultCli = cli && path.isAbsolute(cli) ? cli : undefined
const workerJoin = process.argv[4] === '--box-worker-join-stdin'
const isolatedWorker = workerJoin || process.argv[4] === '--box-worker'

if (
  isolatedWorker &&
  (process.platform !== 'linux' || process.argv[3] !== '--verified-linux-engine')
)
  process.exit(1)

const isolatedHost = process.argv[4] === '--box-host-only'

if (isolatedHost !== isBoxHostLaunch(dataDir)) process.exit(1)
if (isolatedHost) {
  try {
    process.exit(await runBoxHost(dataDir, bundleRoot, vaultCli, apiUrl()))
  } catch {
    console.error('The Mexerica Engine Box host is unavailable.')
    process.exit(1)
  }
}

function deviceIdentity(): DeviceIdentity {
  const file = path.join(dataDir, 'device-identity.json')

  try {
    const saved = parseDeviceIdentity(readFileSync(file, 'utf8'))

    if (saved) return saved
  } catch {
    // None yet.
  }
  const key = readMachineKey()
  const identity = {
    deviceId: key ? stableDeviceId(key, 'cli') : randomUUID(),
    label: defaultDeviceLabel(),
    createdAt: new Date().toISOString(),
  }

  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  writeFileSync(file, JSON.stringify(identity), { mode: 0o600 })

  return identity
}

const device = deviceIdentity()
const bundle = () => readBundle(bundleRoot)
const log = (message: string, data?: Record<string, unknown>) => {
  if (process.env.NUPHOS_DEBUG) console.error(`[agent] ${message}`, data ?? '')
}
let lastSummary = ''
let stopping = false
let tunnel: RuntimeTunnelClient | undefined

// From `nuphos agent` (the keychain trusts the CLI, not node); kept from the agents.
const launchToken = process.env.NUPHOS_SESSION_TOKEN || null

delete process.env.NUPHOS_SESSION_TOKEN
const currentToken = cliSession(launchToken, apiUrl)

setTokenSource(() => Promise.resolve(currentToken())) // API calls go out with the session.
// e2e stands a fake Mac screen host in here (scripts/e2e/fake-mac-screen-host.mjs), on any computer.
const e2eMacScreenHost = process.env.NUPHOS_E2E_MAC_SCREEN_HOST
// A Linux computer with Xvnc, XFCE and open-computer-use gives its sessions one desktop (see desktop-session.mjs).
const desktopWrapper =
  !e2eMacScreenHost && process.platform === 'linux'
    ? availableRuntimeProgram(bundleRoot, 'desktop-session.mjs')
    : undefined
const desktopPool = desktopWrapper ? enableDesktopPool(desktopWrapper, dataDir) : null

if (desktopPool) console.log('Sessions share this computer’s desktop.')
const deviceCredential = await deviceCredentialFor({
  dataDir,
  apiUrl: apiUrl(),
  label: device.label,
  joinToken: workerJoin
    ? await boxWorkerJoin(process.stdin)
    : isolatedWorker
      ? undefined
      : process.env.NUPHOS_JOIN_TOKEN?.trim() || undefined,
  headers: { [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE },
  vaultCli: isolatedWorker ? undefined : vaultCli,
})

if (isBoxHostCredential(deviceCredential) || (isolatedWorker && !deviceCredential?.box))
  process.exit(1)
const deviceId = deviceCredential?.deviceId ?? device.deviceId
// Signed out or signed in again since (the token changed): the agents stop.
const signedIn = deviceCredential ? null : currentToken()
const resolved = deviceCredential
  ? { userId: deviceCredential.userId }
  : hostOwner(
      signedIn ? await callJson<{ id?: string }>('GET', '/auth/me').catch(() => null) : null,
    )

if ('error' in resolved) {
  console.error(resolved.error)
  process.exit(1)
}
const owner = resolved.userId

if (!bundle()) {
  console.error(`No local runtime bundle at ${bundleRoot}.`)
  process.exit(1)
}
const engine = MEXERICA_ENGINE_ENABLED
  ? startVps(deviceCredential, dataDir, bundleRoot, vaultCli, () => tunnel?.sendStatus())
  : undefined
const deps: ConstructorParameters<typeof LocalRuntimeController>[0] = {
  bundle,
  ownsMachine: ownsMachine(deviceCredential),
  dataDir: () => dataDir,
  nodeExecPath: process.execPath,
  backendUrl: apiUrl(),
  ...agentHostDeps(deviceCredential, isolatedWorker ? undefined : vaultCli),
  probeCli: probeAgentCli,
  readUsage: readAgentUsage,
  readCliCache: (userId) => readCliCache(dataDir, userId),
  writeCliCache: (userId, cli) => writeCliCache(dataDir, userId, cli),
  onChange: report,
  prepareAgentHome,
  registerDevice: async () => {
    if (deviceCredential) return
    await callJson('PUT', '/agent/devices', {
      deviceId: device.deviceId,
      label: device.label,
      platform: process.platform,
      model: await machineModel(),
      allowLocalExec: true,
    })
  },
  createProcess: () => new OpenabProcess({ ownsMachine: ownsMachine(deviceCredential) }),
  probeModels: bundledModelProbe(bundle),
  createTunnel: withE2eStagedUpdate(stop, (runtime, runtimeStatus, onChange, runtimeInstances) => {
    const storage = botStorageHost(runtimeStatus)
    const [agentStatus, agentInstances] = agentUpdates.wrap(storage.status, runtimeInstances)
    const [autoStatus, autoInstances] = autoUpdate.wrap(agentStatus, agentInstances)
    const guarded = memoryGuard.wrap(runtime, runtimeStatus, autoStatus, autoInstances)
    const { status, instances, ...access } = cliAccess(guarded, dataDir, bundleRoot, () => tunnel)

    const hostStatus = () => ({ ...status(), ...engine?.status() })

    tunnel = new RuntimeTunnelClient({
      instances,
      activity: autoUpdate.activity,
      sampleMetrics: readDeviceMetrics,
      connectBackend: (reclaim) => {
        const fresh = deviceCredential?.credential ?? currentToken()

        if (!fresh || (!deviceCredential && fresh !== signedIn)) throw new Error('Signed out')

        const headers = {
          authorization: `Bearer ${fresh}`,
          [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        }

        return dialBackend(tunnelUrlFor(apiUrl(), deviceId, reclaim), headers)
      },
      onRevoked: () => {
        try {
          stopAllComputerAccess(dataDir)
        } catch {
          console.warn('[local-runtime] could not save the revoked computer access settings')
        }
        engine?.close()
        void Promise.all([controller.shutdown(), cuaInputCleanup.settle()]).then(() =>
          exitRevoked(),
        )
      },
      ...localFileConnectors(() => controller.state(), bundleRoot, runtime),
      ...access,
      ...cliBrowser(dataDir, findBrowser(), desktopPool),
      connectStorage: storage.connectStorage,
      // Mexerica: a server's runtime image sets this off, so a number never links on the server.
      ...(process.env.MEXERICA_WHATSAPP_BRIDGE === 'off'
        ? {}
        : whatsappBridgeStreams(
            path.join(dataDir, 'whatsapp-bridge', 'sessions'),
            path.join(dataDir, 'whatsapp-bridge', 'component'),
          )),
      connectRuntime: (purpose, provider, instanceId) => {
        if ((provider as string) === 'mexerica-engine')
          return engine?.open(purpose, instanceId) ?? null
        if (instanceId?.startsWith('engine-')) return null
        const running = runtime(provider, instanceId)

        if (!running) return null
        const key = purpose === 'control' ? running.controlKey : running.authKey

        return new WebSocket(`ws://127.0.0.1:${String(running.port)}/acp`, [
          `openab.bearer.${key}`,
          'acp.v1',
        ])
      },
      status: hostStatus,
      onChange: (connected, superseded, revoked) => {
        onChange(connected, superseded, revoked)
        if (superseded || revoked) engine?.close()
        if (superseded) void controller.shutdown().then(() => exitRevoked(dataDir))
      },
      ...desktops(hostStatus, instances),
    })

    return tunnel
  }),
  log,
}
// The operator's own model provider, from this process's environment (host-provider.ts).
const controller = new LocalRuntimeController(withHostProvider(process.env, deps))
const sendStatus = () => tunnel?.sendStatus()

// A desktop appearing or going changes the status; the pool directory says when.
if (desktopPool) watchDesktops(desktopPool, sendStatus)
// A Mac, or Linux on X11 with no desktop pool, shows its own screen (mac-screen.ts).
const macScreen = enableMacScreen(
  dataDir,
  sendStatus,
  e2eMacScreenHost ? 'darwin' : process.platform,
)
const macScreenHost = cliMacScreenHost(bundleRoot, () => owner)
// Keeps this computer's Nuphos current when idle (cli-auto-update.ts) and an agent CLI on request.
const autoUpdate = cliAutoUpdate(apiUrl, sendStatus, isolatedWorker ? {} : process.env)
const agentUpdates = isolatedWorker
  ? imageOnlyUpdates
  : npmAgentUpdate(deps.ownsMachine, deps.userEnv, controller, sendStatus)
const memoryGuard = hostMemoryProtection(() => dataDir, sendStatus, {
  ownsMachine: ownsMachine(deviceCredential),
  log,
})

/** The tunnel's desktops, whose holders ride along with the agents' status. */
function desktops(status: () => LocalRuntimeTunnelStatus, instances?: Instances) {
  if (macScreen) return macScreenDeps(macScreen, status, macScreenHost, instances)
  if (!desktopPool || !desktopWrapper) return {}

  return {
    instances: withDesktopRequests(
      (sessionId) => openDesktop(desktopWrapper, desktopPool, sessionId),
      instances,
    ),
    connectVnc: () => new VncStream(desktopPool),
    status: () => ({ ...status(), ...desktopStatus(desktopWrapper, desktopPool) }),
  }
}

/** One line per agent whenever what the user would see changes. */
function report(): void {
  if (stopping) return
  const summary = formatRuntimeSummary(controller.state().agents)

  if (summary === lastSummary) return
  lastSummary = summary
  console.log(`${new Date().toLocaleTimeString()} ${device.label}\n${summary}`)
}

function stop(message = 'Stopping the local runtimes…'): void {
  if (stopping) process.exit(130)
  stopping = true
  engine?.close()
  memoryGuard.stop()
  console.log(message)
  void controller.shutdown().then(() => process.exit(0))
}

// With a session the agents follow it (signed out or switched user: stop); a Box stops on revocation.
if (!deviceCredential)
  setInterval(() => {
    const fresh = currentToken()

    if (!stopping && fresh !== signedIn)
      stop(brandText('Signed out of Nuphos; stopping the local runtimes.'))
  }, 2_000)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => stop())
console.log(
  brandText(
    `Running this computer's agents for Nuphos as "${device.label}". Press Ctrl-C to stop.`,
  ),
)
console.log(
  'Agents you move onto this computer can be continued by anyone in that team, and their messages run commands here.',
)
await controller.setUser(owner)
setInterval(() => {
  const { agents, instances = [] } = controller.state()
  const signedOut = LOCAL_AGENT_PROVIDERS.filter((p) => {
    const { online, cli } = agents[p]

    return online && cli?.installed === true && !cli.loggedIn
  })

  // Added agents follow their own provider's refresh, which also probes every instance.
  const instanceSignedOut = instances.some(({ cli }) => cli?.installed === true && !cli.loggedIn)

  if (!stopping && (signedOut.length || instanceSignedOut))
    void controller.refresh(false, signedOut)
}, 30_000)
await signInClaude(controller, dataDir, owner, prepareAgentHome)
