// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Must stay first: it sets userData before any other module reads it.
// eslint-disable-next-line import-x/order -- the order is the point
import { isPackagedSmoke, userDataDir } from './main/app-paths'
import path from 'node:path'

import { app, BrowserWindow, ipcMain, nativeTheme, net, session } from 'electron'

import { publicScheme } from '../../backend/src/mexerica/app-link.ts'
import { closeLocalEncoder } from '../../backend/src/mexerica/memory-hybrid/encoder.ts'

import { captureMain, captureMainException, noteUsageDay, shutdownMainAnalytics } from './analytics'
import { apiUrl } from './api-endpoint'
import * as asanaInstall from './asana-install'
import { routeBackendSocketsThroughSystemProxy } from './backend-socket'
import * as cloudflareInstall from './cloudflare-install'
import { watchCrashes } from './crash-reporter'
import * as discordInstall from './discord-install'
import * as githubInstall from './github-install'
import * as gitlabInstall from './gitlab-install'
import * as jiraInstall from './jira-install'
import * as k8s from './k8s'
import * as linearInstall from './linear-install'
import { runtimeDesktops } from './runtime-desktop'
import { runtimeTerminals } from './runtime-terminal'
import { localTerminals } from './local-terminal'
import { stopTerminalBrowser } from './mexerica/terminal-browser.ts'
import { cleanExpiredClipboardFiles } from './mexerica/copy-transfer-ipc.ts'
import { registerAppProtocolHandler, registerAppScheme } from './main/app-protocol'
import { routeFetchThroughChromium } from './main/chromium-fetch'
import { accountsChannels } from './main/channels-accounts'
import { agentChannels } from './main/channels-agent'
import { agentChannelChannels } from './main/channels-agent-channels'
import { agentReadChannels } from './main/channels-agent-read'
import { appChannels } from './main/channels-app'
import { cloudInfraChannels } from './main/channels-cloud-infra'
import { cloudOpsChannels } from './main/channels-cloud-ops'
import { cloudflareChannels } from './main/channels-cloudflare'
import { cloudflareAppsChannels } from './main/channels-cloudflare-apps'
import { connectChannels } from './main/channels-connect'
import { boxChannels } from './main/channels-box'
import { deviceChannels } from './main/channels-device'
import { gitChannels } from './main/channels-git'
import { instructionsChannels } from './main/channels-instructions'
import { integrationsChannels } from './main/channels-integrations'
import { k8sChannels } from './main/channels-k8s'
import { localDiagnosticsChannels } from './main/channels-local-diagnostics'
import { localTerminalChannels } from './main/channels-local-terminal'
import { monitoringChannels } from './main/channels-monitoring'
import { posthogChannels } from './main/channels-posthog'
import { projectWorkspaceChannels } from './main/channels-project-workspaces.ts'
import { teamChannels } from './main/channels-team'
import { vaultChannels } from './main/channels-vault'
import { webhooksChannels } from './main/channels-webhooks'
import { mcpServersChannels } from './main/channels-mcp-servers'
import {
  findDeepLinkInArgv,
  flushPendingDeepLinks,
  handleDeepLink,
  initDeepLinkWindowHooks,
} from './main/deep-links'
import { startDevBackendHealthProbe } from './main/dev-backend-health'
import { isDev } from './main/env'
import { prepareFirstLaunch, setFirstLaunchPending } from './main/first-launch'
import { acquireInstanceLock } from './main/instance-lock'
import { restartWasBackground } from './mexerica/restart-state'
import './main/account-leave'
import { applyAppIcon, readAppIcon, setDockBadge } from './main/app-icon'
import { initBrowserSessionGuards } from './main/browser-sessions'
import { initMainLocale, onMainLocaleChange } from './main/i18n-electron.ts'
import { initLocalDiagnostics, stopLocalDiagnostics } from './main/local-diagnostics-electron'
import { initLocalRuntime, stopLocalRuntime } from './main/local-runtime'
import { resumeLocalSetupSync } from './main/local-setup-watch'
import { installApplicationMenu } from './main/menu'
import { chromeAgentChannels } from './main/mexerica/chrome-agent/channels'
import {
  disposeGlobalDictation,
  globalDictationChannels,
  initGlobalDictation,
} from './main/mexerica/global-dictation-bridge'
import {
  mobileSimulatorChannels,
  stopMobileSimulator,
} from './main/mexerica/mobile-simulator/channels.ts'
import { previewWatchChannels } from './main/mexerica/preview-watch/channels'
import { resourceMonitorChannels } from './main/mexerica/resource-monitor/channels'
import { startSkyberga } from './main/mexerica/skyberga/bootstrap.ts'
import { skybergaEnabled } from './main/mexerica/skyberga/entry.ts'
import { installTray } from './main/mexerica/tray.ts'
import { disposeShowOnScreen, initShowOnScreen } from './main/mexerica/show-on-screen/bridge.ts'
import { teardownOnQuit } from './main/quit-teardown'
import { readPersistedThemeSource } from './main/theme'
import { initAutoUpdaterEvents, startUpdatePolling, stopUpdatePolling } from './main/updater'
import { initWindowChannels } from './main/window-channels'
import { isAppQuitting, markAppQuitting } from './main/window-session'
import { focusedAppWindow, restoreWindows, showMainWindow } from './main/windows'
import { mexericaAgentChannels } from './mexerica/agent-channels'
import { appWebOrigins } from './mexerica/app-web-origins.ts'
import {
  mexericaChannels,
  startCalendlyNotices,
  startSkillPackNotices,
} from './mexerica/main-channels'
import { openingShown } from './mexerica/opening-shown.ts'
import { registerOwnOrigins, registerOwnProcesses } from './mexerica/own-desktop.ts'
import * as plaudInstall from './plaud-install'
import * as podExec from './pod-exec'
import * as posthogInstall from './posthog-install'
import { stopProjectCommands } from './project-workspaces/command-processes.ts'
import { registerWorkspaceTurnGuard } from './project-workspaces/service.ts'
import * as sentryInstall from './sentry-install'
import { resolveShellEnv } from './shell-env'
import * as slackInstall from './slack-install'
import * as terminal from './terminal'

initDeepLinkWindowHooks({ focusedAppWindow, showMainWindow })

app.commandLine.appendSwitch('blink-settings', 'dnsPrefetchingEnabled=false')

// Electron implements elastic overscroll through a renderer-process switch.
// Set it before app readiness so shared renderer processes also receive it;
// a per-window scrollBounce preference can be missed when Chromium reuses a
// renderer that was launched for an earlier webContents.
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('scroll-bounce')
}

// Dev-only: expose a CDP remote-debugging port so an e2e harness can attach to
// the renderer. `bun run dev` claims a free one per instance and records it in
// `bun run dev:instances`. Gated behind ATLAS_DEV_CDP_PORT so prod is
// unaffected. Runs before app.whenReady() below; appendSwitch is a no-op after ready.
if (!app.isPackaged && process.env.ATLAS_DEV_CDP_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.ATLAS_DEV_CDP_PORT)
}

// stdout/stderr are pipes to whoever launched us (the dev launcher, a
// terminal). When that end closes first, the next console.log raises EPIPE
// asynchronously on the stream — with no listener that is an uncaught
// exception and a crash dialog over a window that is otherwise fine.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code !== 'EPIPE') throw err
  })
}

registerAppScheme()

// Custom URL scheme used by app links and OAuth callbacks.
// Dev Electron identifies as com.github.electron, so do not steal the
// production handler unless a local deep-link test explicitly opts in.
if (!isPackagedSmoke) {
  if (!isDev) {
    app.setAsDefaultProtocolClient(publicScheme)
  } else if (process.env.ATLAS_REGISTER_NUPHOS_PROTOCOL === '1' && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(publicScheme, process.execPath, [
      path.resolve(process.argv[1] ?? ''),
    ])
  }
}

// Single-instance lock: required so deep-link relaunches on Windows / Linux are
// delivered to the running window via `second-instance` instead of starting a
// duplicate process.
const claimIntro = prepareFirstLaunch(userDataDir)
const instanceLock = acquireInstanceLock(app)

// Only with the lock: it ends the Crashpad handlers a quit Nuphos left behind (#4708).
void instanceLock.then((got) => {
  if (!got) return app.quit()
  watchCrashes()
  setFirstLaunchPending(isDev || claimIntro())
})

app.on('second-instance', (_event, argv) => {
  if (isAppQuitting()) return
  showMainWindow()
  const url = findDeepLinkInArgv(argv)

  if (url) handleDeepLink(url)
})

app.on('open-url', (event, url) => {
  event.preventDefault()
  handleDeepLink(url)
})

initWindowChannels()

app.on('before-quit', () => {
  markAppQuitting()
})

const DEFERRED_STARTUP_FALLBACK_MS = 1500
let deferredStartupRan = false
let deferredStartupTimer: ReturnType<typeof setTimeout> | null = null
let skyberga: ReturnType<typeof startSkyberga> | undefined
let quitting = false

function clearDeferredStartupTimer() {
  if (!deferredStartupTimer) return
  clearTimeout(deferredStartupTimer)
  deferredStartupTimer = null
}

function startDeferredStartup() {
  const shown = openingShown()

  initLocalDiagnostics()
  // Warm the shell env cache so the first local exec skips the shell probe.
  void shown.then(() => resolveShellEnv()).catch(() => {})
  noteUsageDay()
  app.on('browser-window-focus', () => noteUsageDay())
  startDevBackendHealthProbe()
  // The tunnel's first dial must already know the proxy.
  void routeBackendSocketsThroughSystemProxy(session.defaultSession, apiUrl())
    .catch(() => {})
    .then(() => shown)
    .then(() => {
      if (!quitting) initLocalRuntime()
    })
  applyAppIcon(readAppIcon())
  setDockBadge(0)
  void installTray(showMainWindow).catch((err: unknown) => {
    console.error('[tray]', err)
  })
  startSkillPackNotices()
  startCalendlyNotices()
  initGlobalDictation()
  initShowOnScreen()
  // Load saved locale first so the application menu is built once, then stay in sync.
  void initMainLocale()
    .catch(() => {})
    .finally(() => {
      installApplicationMenu()
      onMainLocaleChange(installApplicationMenu)
    })
  if (!isPackagedSmoke) {
    void initAutoUpdaterEvents()
      .then(() => {
        if (!quitting) startUpdatePolling()
      })
      .catch((err: unknown) => {
        console.error('[updater]', err)
      })
  }
  resumeLocalSetupSync()
}

function runDeferredStartupOnce() {
  if (deferredStartupRan || quitting) return
  deferredStartupRan = true
  clearDeferredStartupTimer()
  startDeferredStartup()
}

registerWorkspaceTurnGuard()

teardownOnQuit(app, () => {
  quitting = true
  clearDeferredStartupTimer()
  stopLocalDiagnostics()
  disposeGlobalDictation()
  disposeShowOnScreen()
  captureMain('app_quit', { minutes: process.uptime() / 60 })
  closeLocalEncoder()
  githubInstall.cancelAllPending()
  gitlabInstall.cancelAllPending()
  cloudflareInstall.cancelAllPending()
  linearInstall.cancelAllPending()
  jiraInstall.cancelAllPending()
  asanaInstall.cancelAllPending()
  sentryInstall.cancelAllPending()
  posthogInstall.cancelAllPending()
  plaudInstall.cancelAllPending()
  slackInstall.cancelAllPending()
  discordInstall.cancelAllPending()
  k8s.stopAllPortForwards()
  terminal.closeAllSshSessions()
  localTerminals.closeAll()
  stopTerminalBrowser()
  runtimeTerminals.closeAll()
  runtimeDesktops.closeAll()
  // Closes exec sessions and triggers deletion of any node-shell pods.
  podExec.closeAllPodExecSessions()
  stopUpdatePolling()
  // Fire-and-forget: what is waiting goes in one request, or is dropped.
  void shutdownMainAnalytics()

  // Hold the exit briefly so in-flight node-shell pod deletions can land —
  // otherwise the app can exit before the API server removes a privileged pod.
  // Bounded by a timeout so quit never hangs.
  return Promise.allSettled([
    podExec.awaitNodeShellCleanup(2000),
    ...(skyberga ? [skyberga.dispose()] : []),
    stopLocalRuntime(),
    stopProjectCommands(),
    stopMobileSimulator(),
  ])
})

app
  .whenReady()
  .then(async () => {
    if (!(await instanceLock)) return
    cleanExpiredClipboardFiles()
    routeFetchThroughChromium(net)
    registerAppProtocolHandler()
    registerOwnProcesses(() => app.getAppMetrics().map((metric) => metric.pid))
    registerOwnOrigins(appWebOrigins)
    if (skybergaEnabled())
      skyberga = startSkyberga({ windows: { last: focusedAppWindow, show: showMainWindow } })
    // Before any window exists: web-contents-created only fires for contents created
    // after registration, or the first window never gets the will-attach-webview hook.
    initBrowserSessionGuards()
    nativeTheme.themeSource = readPersistedThemeSource()

    restoreWindows(restartWasBackground())

    for (const win of BrowserWindow.getAllWindows()) {
      win.once('ready-to-show', () => {
        setImmediate(() => runDeferredStartupOnce())
      })
    }
    deferredStartupTimer = setTimeout(() => runDeferredStartupOnce(), DEFERRED_STARTUP_FALLBACK_MS)
    deferredStartupTimer.unref?.()

    // When the OS appearance changes while themeSource follows it ('system'), the
    // renderer's own `matchMedia('prefers-color-scheme')` change event is
    // unreliable in Electron, so forward the native signal to every window. The
    // renderer decides whether to act on it (only when the preference is System).
    nativeTheme.on('updated', () => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('app:nativeThemeUpdated', {
          shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
        })
      }
    })
    if (process.platform !== 'darwin') {
      const url = findDeepLinkInArgv(process.argv)

      if (url) handleDeepLink(url)
    }
    flushPendingDeepLinks()
    app.on('activate', () => {
      showMainWindow()
    })
  })
  .catch((e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e))

    captureMainException(err, { kind: 'app_bootstrap_failed' })
    console.error('[bootstrap]', err)
  })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

const channels = {
  ...k8sChannels,
  ...appChannels,
  ...mexericaChannels,
  ...mexericaAgentChannels,
  ...localDiagnosticsChannels,
  ...previewWatchChannels,
  ...resourceMonitorChannels,
  ...localTerminalChannels,
  ...projectWorkspaceChannels,
  ...mobileSimulatorChannels,
  ...teamChannels,
  ...accountsChannels,
  ...cloudflareChannels,
  ...cloudflareAppsChannels,
  ...monitoringChannels,
  ...integrationsChannels,
  ...posthogChannels,
  ...connectChannels,
  ...cloudInfraChannels,
  ...cloudOpsChannels,
  ...gitChannels,
  ...agentChannels,
  ...agentReadChannels,
  ...agentChannelChannels,
  ...instructionsChannels,
  ...webhooksChannels,
  ...mcpServersChannels,
  ...deviceChannels,
  ...chromeAgentChannels,
  ...globalDictationChannels,
  ...boxChannels,
  ...vaultChannels,
} as const

for (const [name, handler] of Object.entries(channels)) {
  ipcMain.handle(name, handler as never)
}
