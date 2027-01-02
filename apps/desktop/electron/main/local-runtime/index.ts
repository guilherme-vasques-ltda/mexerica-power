// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the custom-agent wiring adds its lines */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import * as electron from 'electron'
import { MEXERICA_ENGINE_ENABLED } from '../../../src/mexerica/availability.ts'
import { createMetaImageConnection } from '../mexerica/chat-images/meta-image-connection.ts'
import { engineActive, engineCardsOff, modelListEnabled } from '../mexerica/engine/activation.ts'
import { directGoogleAccess } from '../mexerica/engine/google-access-binding.ts'
import { createGoogleAccess } from '../mexerica/google-access.ts'
import { terminalLogins } from '../mexerica/terminal-login.ts'
import { hostMemoryLimit } from '../mexerica/machine-memory/host.ts'
import { memoryLimitFile } from '../mexerica/machine-memory/prefs.ts'
import { logLocalTool } from '../../agent/local-exec.ts'
import { apiUrl, deviceRegistrationAllowed } from '../../api-endpoint.ts'
import { authSession } from '../../auth-session.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { backendProxyEnv, keepBackendProxyIn } from '../../backend-socket.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../client-version.ts'
import { BotStorageDeviceStream } from '../../mexerica/bot-storage-device.ts'
import { whatsappBridgeStreams } from '../../mexerica/whatsapp-bridge-stream.ts'
import { runtimeOverridePath } from '../../mexerica/cli-host-paths.ts'
import { ownerRef, PROJECT_FOLDERS_FILE } from '../../mexerica/project-folders-core.ts'
import { projectBotFolders } from '../../mexerica/project-bot-folder/keeper.ts'
import { approveNativeTool } from '../../mexerica/native-tool-approval.ts'
import { connectBotData } from '../../mexerica/bot-data/channels.ts'
import { withBotData } from '../../mexerica/bot-data/device.ts'
import { privateRoomStreams, withDeviceHosts } from '../../mexerica/private-room-host.ts'
import { screenRenderStreams } from '../../mexerica/screen-render/host.ts'
import { projectPromptMemory } from '../../project-memory/service.ts'
import { resolveShellEnv } from '../../shell-env.ts'
import { readAutoInstall, writeAutoInstall } from '../auto-update-electron.ts'
import { dialDeviceTunnel, syncDeviceRegistration } from '../device-controller.ts'
import { leaves } from '../account-leave-core.ts'
import { readDeviceIdentity, thisMachineDeviceIds } from '../device-identity.ts'
import { readDeviceMetrics } from '../device-metrics.ts'
import { isDev } from '../env.ts'
import { createMexericaAi, offeredModels, withMexericaAi } from '../mexerica/ai-gateway.ts'
import { includeBundledPi } from '../mexerica/bundled-pi.ts'
import { createPiSwitch } from '../mexerica/pi-switch.ts'
import { createPiVideo } from '../mexerica/pi-video.ts'
import { createMeetingSummary } from '../mexerica/meeting-summary.ts'
import { withPiImages } from '../mexerica/pi-image-connections.ts'
import { createVisionService } from '../mexerica/vision/service.ts'
import { visionCards } from '../mexerica/vision/cards.ts'
import { chatImageAccess } from '../mexerica/chat-images/access.ts'
import { createChatImageService } from '../mexerica/chat-images/service.ts'
import { createChatImageStore } from '../mexerica/chat-images/store.ts'
import { deviceAppsStreams } from '../mexerica/device-apps/index.ts'
import { engineAnnouncement, refreshBorrowed } from '../mexerica/engine/announcement.ts'
import { selectionCatalog } from '../mexerica/engine/catalog.ts'
import { engineTransport } from '../mexerica/engine/transport.ts'
import { pairedWith, piHome } from '../mexerica/pi-pair.ts'
import { engineCards, readEngineCardLinks } from '../mexerica/engine/card.ts'
import { originalChatTool } from '../mexerica/engine/chat-tools.ts'
import { reserveEngine } from '../mexerica/engine/external.ts'
import { engineKeyStore } from '../mexerica/engine/windows-store.ts'
import { EngineHost } from '../mexerica/engine/host.ts'
import { engineDirectory } from '../mexerica/engine/location.ts'
import { linuxEngineIssue } from '../mexerica/engine/platform.ts'
import { engineManaged } from '../mexerica/engine/managed.ts'
import { returnPoints } from '../mexerica/engine/return-point.ts'
import { scopeOf } from '../mexerica/engine/profile.ts'
import { nativeObservations } from '../mexerica/engine/native-observations.ts'
import { providerChecks } from '../mexerica/engine/provider-checks.ts'
import { createQuickDecision } from '../mexerica/engine/quick-decision.ts'
import { getUpdaterState, installUpdate, readyUpdate, watchUpdater } from '../updater.ts'
import { probeAgentCli } from './agent-cli.ts'
import { loadLocatedClis, locateCliByHand } from './agent-cli-located.ts'
import { readAgentUsage } from './agent-cli-usage.ts'
import { prepareAgentHome } from './agent-home.ts'
import { localFileConnectors } from './attachment-stream.ts'
import { browserStreams } from './browser-streams.ts'
import { readCliCache, writeCliCache } from './cli-cache.ts'
import { readBundle } from './config.ts'
import { withCustomAgentLaunch, withCustomAgentStatus } from './custom-agent.ts'
import { localProviders, withProviderKey, withProviderStatus } from './custom-provider-local.ts'
import {
  createAgentCredentials,
  withAgentCredentials,
} from '../../mexerica/agent-credentials/launch.ts'
import { credentialScope } from '../../mexerica/agent-credentials/scope.ts'
import { createHelperWrapper, helperScriptPath } from '../../mexerica/agent-credentials/helper.ts'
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
import {
  skybergaConnectionChanged,
  skybergaEnabled,
  skybergaTransport,
} from '../mexerica/skyberga/entry.ts'
import { macScreenApp } from './mac-screen-app.ts'
import { bundledModelProbe } from './bundled-model-probe.ts'
import { hostMemoryProtection } from './memory-protection.ts'
import { collectRunningRuntimes } from './memory-protection-host.ts'
import { OpenabProcess } from './openab-process.ts'
import { startEngineUpdates, stopEngineUpdates } from '../../mexerica/engine-updates-electron.ts'
import { turnCheckpoints } from '../../mexerica/checkpoints/electron.ts'
import { terminalKey } from '../../mexerica/terminal-key/electron.ts'
import { removeLeftVaultFiles } from '../../mexerica/vault-openings.ts'
import * as sleep from './sleep-prevention-electron.ts'
import { RuntimeTunnelClient } from './tunnel-client.ts'
import type { AccountContext } from '../../auth-session.ts'
import type { NativeTest } from '../../mexerica/model-check.ts'
import type { LocalAgentProvider } from './agent-cli.ts'
import type { LocalRuntimeBundle } from './config.ts'
import type { KeyStore } from './custom-provider.ts'
import type { LocalRuntimeState, LocalRuntimeViewState } from './controller-types.ts'
import type { ImageConnections } from '../mexerica/image-connections.ts'

const { app, BrowserWindow, powerMonitor, shell } = electron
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
const providers = localProviders(dataDir, providerKeys, () => controller)

// Credentials the person authorized for one destination, served to local agents (MEP-1564).
export const agentCredentials = createAgentCredentials(dataDir, providerKeys, () =>
  credentialScope(authSession.context()),
)

function imageSession() {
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

  return { userId, token, signal, epoch, api }
}

const sealed = {
  available: () =>
    electron.safeStorage.isEncryptionAvailable() &&
    !(
      process.platform === 'linux' &&
      electron.safeStorage.getSelectedStorageBackend() === 'basic_text'
    ),
  seal: (value: string) => electron.safeStorage.encryptString(value),
  open: (value: Buffer) => electron.safeStorage.decryptString(value),
}

export const vision = createVisionService({
  connections: imageConnections,
  root: dataDir(),
  keys: providerKeys,
  session: imageSession,
})
export const meetingSummary = createMeetingSummary({
  session: imageSession,
  cards: (owner) => visionCards(dataDir(), owner, providerKeys, imageConnections),
})
export const metaImages = createMetaImageConnection({
  store: providerKeys,
  available: () => secureStorageEnabled(),
  changed: (providerId) => chatImages.invalidateProvider(providerId),
})
export const chatImages = createChatImageService({
  session: imageSession,
  cards: (owner) => visionCards(dataDir(), owner, providerKeys, imageConnections),
  connections: imageConnections,
  googleAuthority: (context, id) => googleAccess.authority(context, id),
  metaImageConnection: metaImages,
  authorize: chatImageAccess,
  discover: (input, signal) => providerChecks('discover', input, signal),
  store: createChatImageStore(path.join(app.getPath('userData'), 'chat-images-v1'), sealed),
})
imageConnections.changed = () => {
  vision.refresh()
  chatImages.refresh()
}
const piVideo = createPiVideo()
const mexericaAi = createMexericaAi({ account: () => Promise.resolve(authSession.context()) })

export async function userEnv(fresh?: boolean): Promise<NodeJS.ProcessEnv> {
  return { ...process.env, ...((await resolveShellEnv(fresh)) ?? {}), ...backendProxyEnv() }
}
function broadcastState(): void {
  skybergaConnectionChanged()
  vision.refresh()
  chatImages.refresh()
  const state = getLocalRuntimeState()

  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('localRuntime:state', state)
}
// On a Mac, its owner can watch the Mac's own screen (mac-screen.ts).
const macScreen = macScreenApp(dataDir(), bundleRoot, () => tunnel?.sendStatus())
const memoryGuard = hostMemoryProtection(dataDir, () => tunnel?.sendStatus(), { log: logLocalTool })
const memoryLimit = hostMemoryLimit(dataDir, () => tunnel?.sendStatus())
let tunnel: RuntimeTunnelClient | undefined

/** Mexerica (MEP-2839): the folders the signed-in account picked for its projects on this computer. */
function pickedFolders() {
  const { api, userId } = authSession.context()

  return userId
    ? {
        file: path.join(app.getPath('userData'), PROJECT_FOLDERS_FILE),
        owner: ownerRef(api, userId),
      }
    : undefined
}

export const piSwitch = createPiSwitch(
  () => controller,
  () => {
    broadcastState()
    tunnel?.sendStatus()
  },
)
const controller: LocalRuntimeController = new LocalRuntimeController({
  bundle: findBundle,
  dataDir,
  nodeExecPath: process.execPath,
  get backendUrl() {
    return apiUrl()
  },
  userEnv,
  vault: desktopVault(() => readDeviceIdentity().deviceId),
  readUsage: readAgentUsage,
  readCliCache: (userId) => readCliCache(dataDir(), userId),
  writeCliCache: (userId, cli) => writeCliCache(dataDir(), userId, cli),
  onChange: broadcastState,
  onInstanceRemoved: async (owner, instanceId) => {
    if (owner === controller.state().userId) await refreshBorrowed(engineCatalog, instanceId)
  },
  registerDevice: () => syncDeviceRegistration(),
  ...terminalKey.steps({
    prepareAgentHome,
    probeCli: withCustomAgentStatus(withProviderStatus(probeAgentCli, providerKeys)),
    createProcess: () =>
      withCustomAgentLaunch(
        withProviderKey(
          withAgentCredentials(
            withMexericaAi(
              piVideo.wrap(
                new OpenabProcess({
                  projectFolders: pickedFolders(),
                  memoryLimitFile: memoryLimitFile(dataDir()),
                }),
              ),
              mexericaAi,
            ),
            agentCredentials.broker,
            () =>
              createHelperWrapper(
                dataDir(),
                process.execPath,
                helperScriptPath(app.isPackaged, process.resourcesPath, app.getAppPath()),
              ),
          ),
          providerKeys,
        ),
      ),
  }),
  probeModels: bundledModelProbe(findBundle, providerKeys, (provider, agentHome) =>
    Promise.resolve(terminalKey.probe(agentHome) ?? mexericaAi.probe(provider, agentHome)),
  ),
  providerKeys,
  offersPi: async () => (await offeredModels(authSession.context())).length > 0,
  createTunnel: (runtime, runtimeStatus, onChange, agentInstances) => {
    // Its owner updates this Nuphos from another computer (app-update-request.ts).
    const appTunnel = appUpdateTunnel(withBotData(withDeviceHosts(runtimeStatus)), agentInstances, {
      version: () => app.getVersion(),
      state: getUpdaterState,
      ready: readyUpdate,
      install: () => void installUpdate(),
      autoInstall: { read: readAutoInstall, write: writeAutoInstall },
      changed: () => tunnel?.sendStatus(),
    })
    const [guardedStatus, guardedInstances] = memoryLimit.wrap(
      ...memoryGuard.wrap(runtime, runtimeStatus, appTunnel.status, appTunnel.instances),
    )
    const { status, instances, ...access } = macScreen.accessDeps(
      skybergaTransport(guardedStatus, guardedInstances),
      () => tunnel?.sendStatus(),
    )

    const announcedStatus = () => {
      const state = status()

      return engineActive(authSession.context().signal)
        ? engineAnnouncement(state, engineCatalog)
        : state
    }

    tunnel = new RuntimeTunnelClient({
      pi: piSwitch,
      onRevoked: () => {
        embeddedEngine?.close()
        enginePoints?.forget(dataDir())
        resetNativeControl()
        stopAllComputerAccess(dataDir())
      },
      instances,
      sampleMetrics: memoryLimit.sample(readDeviceMetrics, () =>
        collectRunningRuntimes(runtimeStatus(), runtime),
      ),
      refuseData: memoryLimit.refuse,
      activity: sleep.taskActivity,
      projectMemory: { userId: () => controller.state().userId, read: projectPromptMemory },
      projectFolders: projectBotFolders(),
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
      connectBotData,
      ...{ ...privateRoomStreams(runtime), ...whatsappBridgeStreams(), ...screenRenderStreams() },
      connectRuntime: turnCheckpoints.wrap(
        terminalKey.wrapConnect((purpose, provider, instanceId) => {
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
        }),
      ),
      status: announcedStatus,
      onChange,
      ...macScreen.deps(announcedStatus, () => controller.state().userId, instances),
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
const quickDecision = createQuickDecision({
  root: app.getPath('userData'),
  keys: providerKeys,
  identity: engineIdentity,
  enabled: () =>
    secureStorageEnabled() && skybergaEnabled() && controller.state().connection !== 'revoked',
})
const engineKeys = engineKeyStore(providerKeys)
const engineFile = engineDir && reserveEngine(engineDir)
const modelList = () => modelListEnabled(authSession.context().signal)
const observations = nativeObservations()

export const engineIssue = app.isPackaged && engineFile ? linuxEngineIssue() : undefined
const legacyCards =
  engineFile && !engineIssue
    ? engineCards(dataDir(), providerKeys, (owner) =>
        authSession.context().userId === owner ? readEngineCardLinks(dataDir(), owner) : [],
      )
    : undefined

// A development build keeps the AI's keys in memory only, so nothing could return to them.
const enginePoints = secureStorageEnabled()
  ? returnPoints({
      build: app.getVersion(),
      cipher: () => (sealed.available() ? sealed : null),
    })
  : undefined

export const embeddedEngine: EngineHost | undefined =
  !engineFile || engineIssue
    ? undefined
    : new EngineHost({
        root: dataDir(),
        file: engineFile,
        keys: engineKeys,
        returnPoints: enginePoints,
        cards: legacyCards,
        managed: engineManaged(() => authSession.context()),
        identity: engineIdentity,
        quickDecision,
        monitorAccount: () => authSession.context().signal,
        modelList,
        nativeProviders: {
          observe: observations.observe,
          record: (...args) => observations.record(...args),
          authorize: (_scope, _definition, _key, tool) => originalChatTool(tool),
          approval: approveNativeTool,
          card: (id) => {
            const off = engineCardsOff(authSession.context().signal)

            return engineCatalog
              ?.current()
              ?.profiles.find((row) => row.instanceId === id && row.ready && !off.has(row.card))
          },
          googleAuthority: (context, id) => googleAccess.authority(context, id),
        },
      })
export const engineCatalog: ReturnType<typeof selectionCatalog> | undefined =
  app.isPackaged && secureStorageEnabled() && embeddedEngine && engineFile
    ? selectionCatalog({
        connections: imageConnections,
        host: embeddedEngine,
        file: engineFile,
        root: dataDir(),
        keys: engineKeys,
        identity: engineIdentity,
        quickDecision,
        legacy: legacyCards,
        modelList,
        cardOff: (card) => engineCardsOff(authSession.context().signal).has(card),
        piConnection: pairedWith(dataDir()),
        notify: () => tunnel?.sendStatus(),
      })
    : undefined
withPiImages(imageConnections, (userId, api) => {
  const session = imageSession()

  return session?.userId === userId && session.api === api ? piHome(dataDir(), userId) : undefined
})
export const googleAccess = createGoogleAccess({
  store: providerKeys,
  currentConnection: directGoogleAccess({
    keys: engineKeys,
    root: dataDir(),
    identity: engineIdentity,
    catalog: () => engineCatalog?.current(),
  }),
})
const transport = embeddedEngine && engineCatalog ? engineTransport(embeddedEngine) : undefined

export async function originalPdfTarget(
  instanceId: string,
  team: string,
  chat: string,
  model: string,
) {
  const target = await transport?.nativeTestTarget(instanceId, team, chat, model)

  return target && { instanceId, team, chat, ...target }
}

export function backgroundSummaryTarget(
  instanceId: string,
  team: string,
  chat: string,
  model: string,
) {
  return transport?.nativeTestTarget(instanceId, team, chat, model, true)
}

export const testNativeTool: NativeTest = async (input) => {
  const { instanceId, teamId, chatId, model, check } = input
  const target = await transport?.nativeTestTarget(instanceId, teamId, chatId, model)

  if (!target || !embeddedEngine) return 'route'

  return embeddedEngine.nativeToolTest({
    ...input,
    team: teamId,
    chat: chatId,
    conversation: target.conversation,
    sessionEpoch: target.sessionEpoch,
    bindingRevision: target.bindingRevision,
    check: () => {
      check()
      target.check()
    },
  })
}

function closeEngine() {
  observations.clear()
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

const terminalOffers = terminalLogins()

export async function adoptLocalAgent(provider: unknown, offer?: unknown) {
  const adopt = () => controller.instanceRequest({ method: 'adopt', provider })

  if (offer !== undefined)
    await terminalOffers.confirm(
      provider,
      offer,
      app.getPath('home'),
      dataDir(),
      controller.state(),
      authSession.context(),
      adopt,
    )
  else await adopt()

  return getLocalRuntimeState()
}

const logins = localLogins({
  changed: broadcastState,
  refresh: (provider, restart) => controller.refresh(restart, [provider]),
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

/** Keeps a CLI the person picked by hand as `provider`'s, when it runs. */
export const locateAgent = (provider: LocalAgentProvider, file: string) =>
  locateCliByHand(dataDir(), provider, file)

/** The runtime follows the signed-in account: any change of session stops it first. */
export function initLocalRuntime(): void {
  removeLeftVaultFiles()
  keepBackendProxyIn(path.join(dataDir(), 'backend-proxy'))
  loadLocatedClis(dataDir())
  ;(browserStreams as { start?: () => void }).start?.()
  watchChromeBridge(() => tunnel?.sendStatus())
  sleep.initSleepPrevention(broadcastState)
  startEngineUpdates(userEnv, (provider, restart = false) =>
    controller.refresh(restart, [provider]),
  )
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
    log: logLocalTool,
  })
  // A new backend always comes with a new session, so this one subscription
  // also follows the endpoint.
  const follow = (account: AccountContext, previous?: AccountContext) => {
    resetNativeControl()
    const userId = account.token && deviceRegistrationAllowed(isDev) ? account.userId : null

    if (userId !== controller.state().userId) {
      cancelLocalClaudeLogin()
      cancelLocalCodexLogin()
    }
    closeEngine()
    if (account.token && account.userId)
      enginePoints?.forget(
        dataDir(),
        scopeOf({
          owner: account.userId,
          device: readDeviceIdentity().deviceId,
          server: account.api,
        }),
      )
    // Starting with nobody signed in: whoever left did so before this began to follow.
    else if (previous ? leaves(account, previous) : authSession.settled())
      enginePoints?.forget(dataDir())
    mexericaAi.follow(account.token ? account.userId : null)
    piSwitch.signedIn(JSON.stringify([account.api, userId]))
    const ready = controller.setUser(userId)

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

  includeBundledPi(bundleRoot(), dataDir())
  enginePoints?.keepSwept(dataDir())
  authSession.subscribe(follow)
  follow(authSession.context())
  if (devBuild()) watchDevBundle(bundleRoot(), () => void controller.refresh(true))
  powerMonitor.on('resume', () => {
    broadcastState()
    controller.reconnect()
  })
  powerMonitor.on('unlock-screen', () => controller.reconnect())
}

export function stopLocalRuntime(): Promise<void> {
  resetNativeControl()
  closeEngine()
  mexericaAi.close()
  terminalKey.close()
  vision.close()
  chatImages.close()
  memoryGuard.stop()
  sleep.stopSleepPrevention()
  stopEngineUpdates()
  cancelLocalClaudeLogin()
  cancelLocalCodexLogin()
  ;(browserStreams as { stop?: () => void }).stop?.()

  return controller.shutdown()
}
export function getLocalRuntimeState(): LocalRuntimeViewState {
  const state = controller.state()

  if (deviceRegistrationAllowed(isDev))
    terminalOffers.preview(app.getPath('home'), dataDir(), state, authSession.context())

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
    if (provider === 'opencode') await refreshBorrowed(engineCatalog, instanceId)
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

/** Starts this computer's own agents again, not the added ones, which keep their own sign-in. */
export const restartOwnAgents = (providers: LocalAgentProvider[]) =>
  controller.refresh(true, providers, false, [])

export async function openLocalRuntimeWorkspace(): Promise<void> {
  const { workspace } = controller.state()

  if (!workspace) return
  mkdirSync(workspace, { recursive: true })
  await shell.openPath(workspace)
}
