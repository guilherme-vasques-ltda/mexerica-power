// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the WhatsApp bridge component adds its wiring */
// `nuphos agent`: local agents on Node beside the staged openab, without Electron.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { setGlobalDispatcher } from 'undici'

import { MEXERICA_ENGINE_VPS_ENABLED } from '../../../src/mexerica/availability.ts'
import { brandText } from '../../../src/mexerica/brand.ts'
import { callJson, setTokenSource } from '../../agent/http.ts'
import { apiUrl } from '../../api-endpoint.ts'
import { dialBackend } from '../../backend-socket.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../client-version.ts'
import { botStorageHost } from '../../mexerica/bot-storage-host.ts'
import { availableRuntimeProgram, cliHostPaths } from '../../mexerica/cli-host-paths.ts'
import { cliAccess } from '../../mexerica/computer-access/tunnel.ts'
import { removeLeftVaultFiles } from '../../mexerica/vault-openings.ts'
import { whatsappBridgeStreams } from '../../mexerica/whatsapp-bridge-stream.ts'
import { cliWhatsappProgram } from '../../mexerica/whatsapp-cli-update.ts'
import {
  defaultDeviceLabel,
  machineModel,
  parseDeviceIdentity,
  readMachineKey,
  stableDeviceId,
} from '../device-identity-core.ts'
import { readDeviceMetrics } from '../device-metrics.ts'
import { includeBundledPi } from '../mexerica/bundled-pi.ts'
import { startVps } from '../mexerica/engine/vps.ts'
import { hostMemoryLimit } from '../mexerica/machine-memory/host.ts'
import { managedBrowser } from '../mexerica/managed-browser.ts'
import { createPiSwitch } from '../mexerica/pi-switch.ts'
import { toolPilot } from '../mexerica/tool-pilot.ts'

import { readAgentUsage } from './agent-cli-usage.ts'
import { probeAgentCli } from './agent-cli.ts'
import { prepareAgentHome } from './agent-home.ts'
import { npmAgentUpdate } from './agent-update-request.ts'
import { withE2eStagedUpdate } from './app-update-request.ts'
import { localFileConnectors } from './attachment-stream.ts'
import { bundledModelProbe } from './bundled-model-probe.ts'
import { cliAutoUpdate, readCliAutoInstall } from './cli-auto-update.ts'
import { cliBrowser } from './cli-browser.ts'
import { readCliCache, writeCliCache } from './cli-cache.ts'
import { findBrowser } from './cli-chromium.ts'
import {
  cliSession,
  formatRuntimeSummary,
  hostOwner,
  watchRefreshTargets,
} from './cli-host-session.ts'
import { signInClaude } from './cli-sign-in.ts'
import { stopAllComputerAccess } from './computer-access.ts'
import { readBundle } from './config.ts'
import { LocalRuntimeController } from './controller.ts'
import { cuaInputCleanup } from './cua-host.ts'
import { enableDesktopPool, watchDesktops } from './desktop-pool.ts'
import { deviceCredentialFor, exitRevoked, ownsMachine, tunnelUrlFor } from './device-credential.ts'
import { envProxy } from './env-proxy.ts'
import { withHostProvider } from './host-provider.ts'
import { cliMacScreenHost, enableMacScreen, macScreenDeps } from './mac-screen.ts'
import { collectRunningRuntimes } from './memory-protection-host.ts'
import { memoryLimitFile } from '../mexerica/machine-memory/prefs.ts'
import { hostMemoryProtection } from './memory-protection.ts'
import { OpenabProcess } from './openab-process.ts'
import { poolDesktops } from './pool-desktops.ts'
import { RuntimeTunnelClient } from './tunnel-client.ts'
import { agentHostDeps } from './vault-token.ts'

import type { DeviceIdentity } from '../device-identity-core.ts'
import type { Instances } from './app-update-request.ts'
import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

const proxy = envProxy(process.env)

if (proxy) setGlobalDispatcher(proxy)

const { bundleRoot, dataDir } = cliHostPaths(process.argv[1])
const cli = process.argv[2]
const vaultCli = cli && path.isAbsolute(cli) ? cli : undefined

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
const deviceCredential = await deviceCredentialFor({
  dataDir,
  apiUrl: apiUrl(),
  label: device.label,
  joinToken: process.env.NUPHOS_JOIN_TOKEN?.trim() || undefined,
  headers: { [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE },
  vaultCli,
})
const deviceId = deviceCredential?.deviceId ?? device.deviceId
const agentOnly = deviceCredential?.agentOnly === true
// A Linux computer with Xvnc, XFCE and open-computer-use gives its sessions one desktop (see desktop-session.mjs).
const desktopWrapper =
  !agentOnly && !e2eMacScreenHost && process.platform === 'linux'
    ? availableRuntimeProgram(bundleRoot, 'desktop-session.mjs')
    : undefined
const desktopPool = desktopWrapper ? enableDesktopPool(desktopWrapper, dataDir) : null

if (desktopPool) console.log('Sessions share this computer’s desktop.')
const browser = agentOnly
  ? managedBrowser(
      findBrowser({ PATH: '/usr/bin:/usr/local/bin' }),
      process.env.MEXERICA_MANAGED_BROWSER,
      () => tunnel?.sendStatus(),
    )
  : undefined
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
includeBundledPi(bundleRoot, dataDir)
const piSwitch = createPiSwitch(
  () => controller,
  () => tunnel?.sendStatus(),
)
const engine = MEXERICA_ENGINE_VPS_ENABLED
  ? startVps(deviceCredential, dataDir, bundleRoot, vaultCli, () => tunnel?.sendStatus())
  : undefined
const pilot = toolPilot(
  dataDir,
  ownsMachine(deviceCredential) &&
    Boolean(process.env.NUPHOS_CLI_EXE) &&
    process.platform !== 'win32',
  process.env.MEXERICA_TOOL_UPDATES,
)
const deps: ConstructorParameters<typeof LocalRuntimeController>[0] = {
  bundle,
  ownsMachine: ownsMachine(deviceCredential),
  dataDir: () => dataDir,
  nodeExecPath: process.execPath,
  backendUrl: apiUrl(),
  ...agentHostDeps(deviceCredential, vaultCli),
  probeCli: (provider, env, home) =>
    probeAgentCli(provider, pilot.environment(provider, env), home),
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
  // The server shows it only to whoever may use IA do Mexerica (pi-mexerica-ai.ts).
  offersPi: () => Promise.resolve(true),
  createProcess: () =>
    new OpenabProcess({
      ownsMachine: ownsMachine(deviceCredential),
      confineCli: vaultCli,
      memoryLimitFile: memoryLimitFile(dataDir),
    }),
  probeModels: bundledModelProbe(bundle),
  createTunnel: withE2eStagedUpdate(stop, (runtime, runtimeStatus, onChange, runtimeInstances) => {
    const storage = botStorageHost(runtimeStatus)
    const [agentStatus, agentInstances] = agentUpdates.wrap(storage.status, runtimeInstances)
    const [autoStatus, autoInstances] = autoUpdate.wrap(agentStatus, agentInstances)
    const guarded = memoryLimit.wrap(
      ...memoryGuard.wrap(runtime, runtimeStatus, autoStatus, autoInstances),
    )
    const { status, instances, ...access } = cliAccess(guarded, dataDir, bundleRoot, () => tunnel)

    const hostStatus = () => ({
      ...status(),
      ...engine?.status(),
      ...(browser ? { managedBrowser: browser.status() } : {}),
    })

    tunnel = new RuntimeTunnelClient({
      pi: piSwitch,
      instances,
      activity: autoUpdate.activity,
      sampleMetrics: memoryLimit.sample(readDeviceMetrics, () =>
        collectRunningRuntimes(runtimeStatus(), runtime),
      ),
      refuseData: memoryLimit.refuse,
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
        browser?.stop()
        void Promise.all([controller.shutdown(), cuaInputCleanup.settle()]).then(() =>
          exitRevoked(),
        )
      },
      ...(browser
        ? {
            connectManagedBrowser: browser.connect,
            connectExec: access.connectExec,
            internalExecOnly: true,
          }
        : {
            ...localFileConnectors(() => controller.state(), bundleRoot, runtime),
            ...access,
            ...cliBrowser(dataDir, findBrowser(), desktopPool),
          }),
      connectStorage: storage.connectStorage,
      // Mexerica: a server's runtime image sets this off, so a number never links on the server.
      ...(agentOnly || process.env.MEXERICA_WHATSAPP_BRIDGE === 'off'
        ? {}
        : whatsappBridgeStreams(
            path.join(dataDir, 'whatsapp-bridge', 'sessions'),
            path.join(dataDir, 'whatsapp-bridge', 'component'),
            whatsappProgram,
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
        if (!connected) browser?.clearTurns()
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

removeLeftVaultFiles()
const sendStatus = () => tunnel?.sendStatus()

// A desktop appearing or going changes the status; the pool directory says when.
if (desktopPool) watchDesktops(desktopPool, sendStatus)
// A Mac, or Linux on X11 with no desktop pool, shows its own screen (mac-screen.ts).
const macScreen = agentOnly
  ? undefined
  : enableMacScreen(dataDir, sendStatus, e2eMacScreenHost ? 'darwin' : process.platform)
const macScreenHost = cliMacScreenHost(bundleRoot, () => owner)
// Keeps this computer's Nuphos current when idle (cli-auto-update.ts) and an agent CLI on request.
const agentUpdates = npmAgentUpdate(deps.ownsMachine, deps.userEnv, controller, sendStatus)
const autoUpdate = cliAutoUpdate(apiUrl, sendStatus, process.env, undefined, async (idle) => {
  await pilot
    .check(
      async () => (await idle()) && !agentUpdates.updating(),
      (provider) => Boolean(controller.state().agents[provider].cli?.installed),
      deps.userEnv,
    )
    .catch(() => log('Tool update deferred'))
})
const whatsappProgram = cliWhatsappProgram({
  enabled: () => readCliAutoInstall(dataDir).enabled,
})
const memoryLimit = hostMemoryLimit(() => dataDir, sendStatus)
const memoryGuard = hostMemoryProtection(() => dataDir, sendStatus, {
  ownsMachine: ownsMachine(deviceCredential),
  log,
})

/** The tunnel's desktops, whose holders ride along with the agents' status. */
function desktops(status: () => LocalRuntimeTunnelStatus, instances?: Instances) {
  if (macScreen) return macScreenDeps(macScreen, status, macScreenHost, instances)
  if (!desktopPool || !desktopWrapper) return {}

  return poolDesktops(desktopPool, desktopWrapper, dataDir, status, instances)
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
  browser?.stop()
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
void browser?.start().catch(() => log('Managed browser unavailable'))
let refreshing = false

setInterval(() => {
  if (stopping || refreshing) return
  const { providers, instanceIds } = watchRefreshTargets(controller.state())

  if (!providers.length && !instanceIds.length) return
  refreshing = true
  void controller.refresh(false, providers, false, instanceIds).finally(() => {
    refreshing = false
  })
}, 30_000)
await signInClaude(controller, dataDir, owner, prepareAgentHome)
