// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the custom-agent wiring adds its lines */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, powerMonitor, shell } from 'electron'
import { MEXERICA_ENGINE_ENABLED } from '../../../src/mexerica/availability.ts'
import { engineActive } from '../mexerica/engine/activation.ts'
import { logLocalTool } from '../../agent/local-exec.ts'
import { apiUrl, deviceRegistrationAllowed } from '../../api-endpoint.ts'
import { authSession } from '../../auth-session.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../client-version.ts'
import { BotStorageDeviceStream } from '../../mexerica/bot-storage-device.ts'
import { whatsappBridgeStreams } from '../../mexerica/whatsapp-bridge-stream.ts'
import { runtimeOverridePath } from '../../mexerica/cli-host-paths.ts'
import { privateRoomStreams, withDeviceHosts } from '../../mexerica/private-room-host.ts'
import { projectPromptMemory } from '../../project-memory/service.ts'
import { resolveShellEnv } from '../../shell-env.ts'
import { readAutoInstall, writeAutoInstall } from '../auto-update-electron.ts'
import { nodeFetch } from '../chromium-fetch.ts'
import { dialDeviceTunnel, syncDeviceRegistration } from '../device-controller.ts'
import { readDeviceIdentity, thisMachineDeviceIds } from '../device-identity.ts'
import { readDeviceMetrics } from '../device-metrics.ts'
import { isDev } from '../env.ts'
import { createMexericaAi, withMexericaAi } from '../mexerica/ai-gateway.ts'
import { createVisionService } from '../mexerica/vision/service.ts'
import { deviceAppsStreams } from '../mexerica/device-apps/index.ts'
import { engineAnnouncement, refreshBorrowed } from '../mexerica/engine/announcement.ts'
import { selectionCatalog } from '../mexerica/engine/catalog.ts'
import { engineTransport } from '../mexerica/engine/transport.ts'
import { engineCards, readEngineCardLinks } from '../mexerica/engine/card.ts'
import { engineOpenRouterSources } from '../mexerica/engine/openrouter-sources.ts'
import { readOpenRouterUsage } from '../mexerica/openrouter-usage.ts'
import { createOpenRouterSampler } from '../mexerica/openrouter-usage-sampler.ts'
import { openCodeOpenRouterSources } from '../mexerica/opencode-openrouter-sources.ts'
import { reserveEngine } from '../mexerica/engine/external.ts'
import { engineKeyStore } from '../mexerica/engine/windows-store.ts'
import { EngineHost } from '../mexerica/engine/host.ts'
import { engineDirectory } from '../mexerica/engine/location.ts'
import { linuxEngineIssue } from '../mexerica/engine/platform.ts'
import { engineManaged } from '../mexerica/engine/managed.ts'
import { getUpdaterState, installUpdate, readyUpdate, watchUpdater } from '../updater.ts'
import { probeAgentCli } from './agent-cli.ts'
import { readAgentUsage } from './agent-cli-usage.ts'
import { prepareAgentHome } from './agent-home.ts'
import { localFileConnectors } from './attachment-stream.ts'
import { browserStreams } from './browser-streams.ts'
import { readCliCache, writeCliCache } from './cli-cache.ts'
import { readBundle } from './config.ts'
import { withCustomAgentLaunch, withCustomAgentStatus } from './custom-agent.ts'
import { localProviders, withProviderKey, withProviderStatus } from './custom-provider-local.ts'
import { PROVIDER_KEYCHAIN_SERVICE } from './custom-provider.ts'
import { LocalRuntimeController } from './controller.ts'
import { desktopVault } from './desktop-vault-tokens.ts'
import { watchDevBundle } from './dev-bundle.ts'
import { tunnelUrlFor } from './device-credential.ts'
import { startDiskMaintenance } from './disk-usage.ts'
import { appUpdateStatus, appUpdateTunnel } from './app-update-request.ts'
import { localLogins } from './local-logins.ts'
import { stopAllComputerAccess } from './computer-access.ts'
import { resetNativeControl, watchChromeBridge } from '../mexerica/chrome-agent/controller.ts'
import { skybergaConnectionChanged, skybergaTransport } from '../mexerica/skyberga/entry.ts'
import { macScreenApp } from './mac-screen-app.ts'
import { bundledModelProbe } from './bundled-model-probe.ts'
import { hostMemoryProtection } from './memory-protection.ts'
import { OpenabProcess } from './openab-process.ts'
import { startEngineUpdates, stopEngineUpdates } from '../../mexerica/engine-updates-electron.ts'
import * as sleep from './sleep-prevention-electron.ts'
import { RuntimeTunnelClient } from './tunnel-client.ts'
import type { AccountContext } from '../../auth-session.ts'
import type { LocalRuntimeBundle } from './config.ts'
import type { KeyStore } from './custom-provider.ts'
import type { LocalRuntimeState, LocalRuntimeViewState } from './controller-types.ts'
import type { ImageConnections } from '../mexerica/image-connections.ts'
const dataDir = () => path.join(app.getPath('userData'), 'local-runtime')
const devBuild = () => !app.isPackaged && !process.env.NUPHOS_LOCAL_RUNTIME_DIR

export function bundleRoot(): string {
  if (process.env.NUPHOS_LOCAL_RUNTIME_DIR)
    return runtimeOverridePath(process.env.NUPHOS_LOCAL_RUNTIME_DIR)
  if (app.isPackaged) return path.join(process.resourcesPath, 'local-runtime')

  return path.join(
    app.getAppPath(),
    'build',
    'local-runtime',
    `${process.platform}-${process.arch}`,
  )
}
const findBundle = (): LocalRuntimeBundle | null => readBundle(bundleRoot())
// A dev build keeps keys in memory until it quits, out of the OS credential store (token-store.ts).
const devKeys = new Map<string, string>()
const imageConnections: ImageConnections = {}
const providerKeys: KeyStore = secureStorageEnabled()
  ? keychainFor(PROVIDER_KEYCHAIN_SERVICE)
  : {
      get: (account) => Promise.resolve(devKeys.get(account) ?? null),
      set: (account, key) => {
        devKeys.set(account, key)

        return Promise.resolve()
      },
      delete: (account) => Promise.resolve(devKeys.delete(account)),
    }

// Credentials shared with Decisions stay in main and use the same per-agent items.
export const localProviderCredentials = {
  get: providerKeys.get,
  has: (account: string) => Promise.resolve(devKeys.has(account)),
}
const providers = localProviders(
  dataDir,
  providerKeys,
  () => controller,
  (provider) => {
    if (provider === 'opencode') void openRouter.changed()
  },
)

export const vision = createVisionService({
  connections: imageConnections,
  root: dataDir(),
  keys: providerKeys,
  session: () => {
    const { userId, token, signal, epoch, api } = authSession.context()
    const state = controller.state()

    if (
      !engineActive(signal) ||
      !token ||
      !userId ||
      userId !== state.userId ||
      state.connection === 'revoked'
    )
      return null

    return { userId, signal, epoch, api }
  },
})
const mexericaAi = createMexericaAi({ account: () => Promise.resolve(authSession.context()) })

export async function userEnv(fresh?: boolean): Promise<NodeJS.ProcessEnv> {
  return { ...process.env, ...((await resolveShellEnv(fresh)) ?? {}) }
}
function broadcastState(): void {
  skybergaConnectionChanged()
  vision.refresh()
  const state = getLocalRuntimeState()

  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('localRuntime:state', state)
}
// On a Mac, its owner can watch the Mac's own screen (mac-screen.ts).
const macScreen = macScreenApp(dataDir(), bundleRoot, () => tunnel?.sendStatus())
const memoryGuard = hostMemoryProtection(dataDir, () => tunnel?.sendStatus(), { log: logLocalTool })
let tunnel: RuntimeTunnelClient | undefined

const controller: LocalRuntimeController = new LocalRuntimeController({
  bundle: findBundle,
  dataDir,
  nodeExecPath: process.execPath,
  get backendUrl() {
    return apiUrl()
  },
  userEnv,
  vault: desktopVault(() => readDeviceIdentity().deviceId),
  probeCli: withCustomAgentStatus(withProviderStatus(probeAgentCli, providerKeys)),
  readUsage: readAgentUsage,
  readCliCache: (userId) => readCliCache(dataDir(), userId),
  writeCliCache: (userId, cli) => writeCliCache(dataDir(), userId, cli),
  onChange: broadcastState,
  onInstanceRemoved: async (owner, instanceId) => {
    if (owner !== controller.state().userId) return
    void openRouter.changed()
    await refreshBorrowed(engineCatalog, instanceId)
  },
  prepareAgentHome,
  registerDevice: () => syncDeviceRegistration(),
  createProcess: () =>
    withCustomAgentLaunch(
      withProviderKey(withMexericaAi(new OpenabProcess(), mexericaAi), providerKeys),
    ),
  probeModels: bundledModelProbe(findBundle, providerKeys, mexericaAi.probe),
  providerKeys,
  createTunnel: (runtime, runtimeStatus, onChange, agentInstances) => {
    // Its owner updates this Nuphos from another computer (app-update-request.ts).
    const appTunnel = appUpdateTunnel(withDeviceHosts(runtimeStatus), agentInstances, {
      version: () => app.getVersion(),
      state: getUpdaterState,
      ready: readyUpdate,
      install: installUpdate,
      autoInstall: { read: readAutoInstall, write: writeAutoInstall },
      changed: () => tunnel?.sendStatus(),
    })
    const [guardedStatus, guardedInstances] = memoryGuard.wrap(
      runtime,
      runtimeStatus,
      appTunnel.status,
      appTunnel.instances,
    )
    const { status, instances, ...access } = macScreen.accessDeps(
      skybergaTransport(guardedStatus, guardedInstances),
      () => tunnel?.sendStatus(),
    )
    // The engine's announcement and this computer's OpenRouter readings (MEP-794) ride on every status.
    const quotaAwareStatus = () => {
      const report = openRouter.report()
      const announced = engineActive(authSession.context().signal)
        ? engineAnnouncement(status(), engineCatalog)
        : status()

      return report ? { ...announced, openRouterQuota: report } : announced
    }

    tunnel = new RuntimeTunnelClient({
      onRevoked: () => {
        resetNativeControl()
        stopAllComputerAccess(dataDir())
      },
      instances,
      sampleMetrics: readDeviceMetrics,
      activity: sleep.taskActivity,
      projectMemory: { userId: () => controller.state().userId, read: projectPromptMemory },
      connectBackend: (reclaim) => {
        if (!deviceRegistrationAllowed(isDev))
          throw new Error('Development builds do not register computers with Nuphos Cloud')
        const { api, token } = authSession.context()

        if (!token) throw new Error('Not signed in')

        return dialDeviceTunnel(tunnelUrlFor(api, readDeviceIdentity().deviceId, reclaim), {
          authorization: `Bearer ${token}`,
          [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        })
      },
      ...localFileConnectors(() => controller.state(), bundleRoot(), runtime),
      ...access,
      ...browserStreams,
      ...deviceAppsStreams(bundleRoot()),
      connectStorage: () => new BotStorageDeviceStream(),
      ...{ ...privateRoomStreams(runtime), ...whatsappBridgeStreams() },
      connectRuntime: (purpose, provider, instanceId) => {
        if ((provider as string) === 'mexerica-engine')
          return engineActive(authSession.context().signal) &&
            instanceId &&
            engineCatalog?.current()?.profiles.some((p) => p.ready && p.instanceId === instanceId)
            ? (transport?.open(purpose, instanceId) ?? null)
            : null
        if (instanceId?.startsWith('engine-')) return null
        const running = runtime(provider, instanceId)

        if (!running) return null
        const key = purpose === 'control' ? running.controlKey : running.authKey

        return new WebSocket(`ws://127.0.0.1:${String(running.port)}/acp`, [
          `openab.bearer.${key}`,
          'acp.v1',
        ])
      },
      status: quotaAwareStatus,
      onChange,
      // Spread last: its own status wraps this one, so it must wrap the quota-aware status too.
      ...macScreen.deps(quotaAwareStatus, () => controller.state().userId, instances),
    })

    return tunnel
  },
  log: logLocalTool,
})

// Reserve the local engine before starting any external updates, even if its file is missing.
const engineDir = MEXERICA_ENGINE_ENABLED
  ? engineDirectory(app, process.resourcesPath, devBuild())
  : undefined

function engineIdentity() {
  const { userId, token, api, signal } = authSession.context()

  return engineActive(signal) && token && userId && userId === controller.state().userId
    ? { owner: userId, device: readDeviceIdentity().deviceId, server: api }
    : null
}
const engineKeys = engineKeyStore(providerKeys)
const engineFile = engineDir && reserveEngine(engineDir)
const cards = engineCards(dataDir(), providerKeys, (owner) =>
  authSession.context().userId === owner ? readEngineCardLinks(dataDir(), owner) : [],
)

export const engineIssue = app.isPackaged && engineFile ? linuxEngineIssue() : undefined
export const embeddedEngine =
  !engineFile || engineIssue
    ? undefined
    : new EngineHost({
        root: dataDir(),
        file: engineFile,
        keys: engineKeys,
        cards,
        managed: engineManaged(() => authSession.context()),
        identity: engineIdentity,
      })
export const engineCatalog =
  app.isPackaged && secureStorageEnabled() && embeddedEngine && engineFile
    ? selectionCatalog({
        connections: imageConnections,
        host: embeddedEngine,
        file: engineFile,
        root: dataDir(),
        keys: engineKeys,
        identity: engineIdentity,
        notify: () => {
          void openRouter.changed()
          tunnel?.sendStatus()
        },
      })
    : undefined
const transport = embeddedEngine && engineCatalog ? engineTransport(embeddedEngine) : undefined

/** Who the OpenRouter readings belong to: the signed-in owner of this computer's agents. */
function openRouterOwner() {
  const { userId, token } = authSession.context()
  const state = controller.state()

  return token && userId && userId === state.userId && state.connection !== 'revoked'
    ? userId
    : null
}
// This computer's OpenRouter keys, read here and reported with its presence (MEP-794).
const openRouter = createOpenRouterSampler({
  owner: openRouterOwner,
  sources: async () => {
    const userId = openRouterOwner()

    if (!userId) return []
    const engine =
      engineActive(authSession.context().signal) && engineCatalog
        ? await engineOpenRouterSources({
            state: engineCatalog.current(),
            identity: engineIdentity,
            revision: engineCatalog.revision,
            root: dataDir(),
            keys: engineKeys,
            cards,
          }).catch(() => [])
        : []

    return [
      ...openCodeOpenRouterSources(
        dataDir(),
        providerKeys,
        userId,
        controller.state().instances ?? [],
      ),
      ...engine,
    ]
  },
  // Keep a 3xx response available for explicit rejection after Chromium replaces global fetch.
  read: (key) => readOpenRouterUsage(key, { fetchImpl: nodeFetch, now: Date.now }),
  notify: () => tunnel?.sendStatus(),
})

function closeEngine() {
  engineCatalog?.reset()
  transport?.close()
  embeddedEngine?.close()
}

// The tunnel status names the app's update: announce a change, not every progress tick.
let announcedApp = ''

watchUpdater(() => {
  const next = JSON.stringify(appUpdateStatus(app.getVersion(), getUpdaterState()))

  if (next === announcedApp) return
  announcedApp = next
  tunnel?.sendStatus()
})

export const commitLocalAgent = (instanceId: string) =>
  controller.instanceRequest({ method: 'commit', instanceId })

export const discardLocalAgent = (instanceId: string) =>
  controller.instanceRequest({ method: 'remove', instanceId })

export const adoptLocalAgent = (provider: unknown) =>
  controller.instanceRequest({ method: 'adopt', provider }).then(getLocalRuntimeState)

const logins = localLogins({
  changed: broadcastState,
  refresh: (provider) => controller.refresh(true, [provider]),
  adopt: adoptLocalAgent,
  userId: () => controller.state().userId,
  userEnv,
  userDir: (userId) => path.join(dataDir(), 'users', userId),
  ownerHome: () => app.getPath('home'),
  bundleRoot,
})

export const submitLocalClaudeLoginCode = (code: unknown) => logins.submitClaudeCode(code)
export const applyLocalApiKey = (provider: unknown, key: unknown) =>
  logins.applyApiKey(provider, key)
export const startLocalClaudeLogin = () => logins.start('claude-code')
export const startLocalCodexLogin = () => logins.start('codex')
export const cancelLocalClaudeLogin = () => logins.cancel('claude-code')
export const cancelLocalCodexLogin = () => logins.cancel('codex')

/** The runtime follows the signed-in account: any change of session stops it first. */
export function initLocalRuntime(): void {
  watchChromeBridge(() => tunnel?.sendStatus())
  sleep.initSleepPrevention(broadcastState)
  startEngineUpdates(userEnv)
  // One pass on its own, well after launch: the size of the workspace is worth
  // knowing, and not worth slowing a start for.
  startDiskMaintenance({
    workspaces: () => {
      const state = controller.state()

      return [
        ...(state.workspace ? [state.workspace] : []),
        ...(state.instances ?? []).flatMap((instance) =>
          instance.workspace ? [instance.workspace] : [],
        ),
      ]
    },
    leftAlone: null,
    log: logLocalTool,
  })
  // A new backend always comes with a new session, so this one subscription
  // also follows the endpoint.
  const follow = (account: AccountContext) => {
    resetNativeControl()
    const userId = account.token && deviceRegistrationAllowed(isDev) ? account.userId : null

    if (userId !== controller.state().userId) {
      cancelLocalClaudeLogin()
      cancelLocalCodexLogin()
    }
    openRouter.stop()
    closeEngine()
    mexericaAi.follow(account.token ? account.userId : null)
    const ready = controller.setUser(userId)

    // Never in the way of the runtime starting: the first read waits for it.
    if (userId)
      void ready
        .then(() => {
          if (!account.signal.aborted) return openRouter.refresh()
        })
        .catch(() => undefined)

    if (MEXERICA_ENGINE_ENABLED && userId && account.token) {
      const signed = { ...account, token: account.token }

      void ready
        .then(async () => {
          const { capable } = await import('../../mexerica/engine-capabilities.ts')

          if (signed.signal.aborted || !(await capable(signed))) return
          await engineCatalog?.refresh()
          if (!signed.signal.aborted) tunnel?.sendStatus()
        })
        .catch(() => {})
    }
  }

  authSession.subscribe(follow)
  follow(authSession.context())
  if (devBuild()) watchDevBundle(bundleRoot(), () => void controller.refresh(true))
  powerMonitor.on('resume', () => {
    void openRouter.refresh()
    broadcastState()
    controller.reconnect()
  })
  powerMonitor.on('unlock-screen', () => controller.reconnect())
}

export function stopLocalRuntime(): Promise<void> {
  openRouter.stop()
  resetNativeControl()
  closeEngine()
  mexericaAi.close()
  vision.close()
  memoryGuard.stop()
  sleep.stopSleepPrevention()
  stopEngineUpdates()
  cancelLocalClaudeLogin()
  cancelLocalCodexLogin()

  return controller.shutdown()
}
export function getLocalRuntimeState(): LocalRuntimeViewState {
  const state = controller.state()

  return {
    ...state,
    detectionDisabled: !deviceRegistrationAllowed(isDev),
    sleepPrevention: sleep.sleepState(),
    claudeLogin: logins.state('claude-code'),
    codexLogin: logins.state('codex'),
    deviceId: readDeviceIdentity().deviceId,
    machineDeviceIds: thisMachineDeviceIds(),
    ...(state.userId ? providers.of(state.userId) : {}),
  }
}
/** Saves this computer's custom agent, or with null removes it, then restarts it. */
export async function setLocalCustomAgent(value: unknown): Promise<LocalRuntimeState> {
  await providers.setAgent(value)

  return getLocalRuntimeState()
}
/** Saves a provider for one agent, or with null removes it, then restarts that agent. */
export async function setLocalCustomProvider(
  provider: unknown,
  value: unknown,
  instanceId?: unknown,
): Promise<LocalRuntimeState> {
  try {
    await providers.set(provider, value, instanceId)
  } finally {
    if (provider === 'opencode') {
      await refreshBorrowed(engineCatalog, instanceId)
      void openRouter.refresh()
    }
  }

  vision.refresh()

  return getLocalRuntimeState()
}
/** Tests a provider for one agent with one request, before or without saving it. */
export const checkLocalCustomProvider = providers.check
export async function refreshLocalRuntime(): Promise<LocalRuntimeState> {
  await controller.refresh()

  return getLocalRuntimeState()
}

/** Dials this computer's connection again; one that was revoked starts over, registering it anew. */
export async function reconnectLocalRuntime(): Promise<LocalRuntimeViewState> {
  const { userId, connection } = controller.state()

  if (userId && connection === 'revoked') {
    await controller.setUser(null)
    await controller.setUser(userId)
  } else controller.reconnect()

  return getLocalRuntimeState()
}

export async function openLocalRuntimeWorkspace(): Promise<void> {
  const { workspace } = controller.state()

  if (!workspace) return
  mkdirSync(workspace, { recursive: true })
  await shell.openPath(workspace)
}
