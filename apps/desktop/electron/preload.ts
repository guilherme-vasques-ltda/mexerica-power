// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { contextBridge, ipcRenderer } from 'electron'
import { createSkybergaPreloadApi } from './preload-parts/skyberga'

import { COPY_TRANSFER_ARG, COPY_TRANSFER_CHANNEL } from '../shared/mexerica/copy-transfer.ts'
import { clockPreloadApi } from './mexerica/clock-format-preload'
import { draftPreloadApi } from './mexerica/draft-preload'
import { metaPdfApi } from './mexerica/meta-pdf-preload'
import { previewWatchApi } from './mexerica/preview-watch-preload'
import { resourceMonitorApi } from './mexerica/resource-monitor-preload'
import { usageDataApi } from './mexerica/usage-data-preload'
import { responsesAttachmentApi } from './mexerica/responses-attachment-preload'
import { showOnScreenApi } from './mexerica/show-on-screen-preload'
import { agentApi } from './preload-parts/api-agent'
import { agentTriggerActionsApi } from './preload-parts/api-agent-trigger-actions'
import { appConfigApi } from './preload-parts/api-app-config'
import { awsApi } from './preload-parts/api-aws'
import { bindingAccessApi } from './preload-parts/api-binding-access'
import { browserExtensionsApi } from './preload-parts/api-browser-extensions'
import { canvaApi } from './preload-parts/api-canva'
import { channelsApi } from './preload-parts/api-channels'
import { cloudAccountsApi } from './preload-parts/api-cloud-accounts'
import { cloudOpsApi } from './preload-parts/api-cloud-ops'
import { cloudflareApi } from './preload-parts/api-cloudflare'
import { connectApi } from './preload-parts/api-connect'
import { databasesApi } from './preload-parts/api-databases'
import { deviceApi } from './preload-parts/api-device'
import { figmaApi } from './preload-parts/api-figma'
import { githubCliApi } from './preload-parts/api-github-cli'
import { instructionsApi } from './preload-parts/api-instructions'
import { integrationsApi } from './preload-parts/api-integrations'
import { k8sAppApi } from './preload-parts/api-k8s-app'
import { localDiagnosticsApi } from './preload-parts/api-local-diagnostics'
import { localTerminalApi } from './preload-parts/api-local-terminal'
import { mcpServersApi } from './preload-parts/api-mcp-servers'
import { plaudApi } from './preload-parts/api-plaud'
import { posthogApi } from './preload-parts/api-posthog'
import { projectWorkspaceApi } from './preload-parts/api-project-workspaces.ts'
import { sessionAccessApi } from './preload-parts/api-session-access'
import { sidebarGesturesApi } from './preload-parts/api-sidebar-gestures'
import { signInSessionsApi } from './preload-parts/api-sign-in-sessions'
import { supabaseApi } from './preload-parts/api-supabase'
import { teamApi } from './preload-parts/api-team'
import { teamOAuthApi } from './preload-parts/api-team-oauth'
import { vaultApi } from './preload-parts/api-vault'
import { vercelApi } from './preload-parts/api-vercel'
import { voiceApi } from './preload-parts/api-voice'
import { vpsApi } from './preload-parts/api-vps'
import { webhooksApi } from './preload-parts/api-webhooks'
import { whatsappApi } from './preload-parts/api-whatsapp'
import { windowSessionApi } from './preload-parts/api-window-session'
import { lockSubFrame } from './preload-parts/subframe-lock'
import { mobileSimulatorApi } from './mexerica/mobile-simulator-preload.ts'

import type { CopyTransferSource } from '../shared/mexerica/copy-transfer.ts'
import type { AppearanceDocument } from './mexerica/skyberga/appearance-document.ts'

const api = {
  metaPdf: metaPdfApi,
  clock: clockPreloadApi,
  ...draftPreloadApi,
  ...appConfigApi,
  ...usageDataApi,
  ...localDiagnosticsApi,
  ...previewWatchApi,
  ...resourceMonitorApi,
  ...localTerminalApi,
  ...projectWorkspaceApi,
  ...mobileSimulatorApi,
  ...k8sAppApi,
  ...responsesAttachmentApi,
  ...teamApi,
  ...voiceApi,
  ...showOnScreenApi,
  ...cloudflareApi,
  ...cloudAccountsApi,
  ...databasesApi,
  ...(process.argv.includes(COPY_TRANSFER_ARG)
    ? {
        fileTransferCopyOne: (source: CopyTransferSource) =>
          ipcRenderer.invoke(COPY_TRANSFER_CHANNEL, source),
      }
    : {}),
  ...deviceApi,
  ...awsApi,
  ...cloudOpsApi,
  ...teamOAuthApi,
  ...githubCliApi,
  ...agentApi,
  ...agentTriggerActionsApi,
  ...integrationsApi,
  ...posthogApi,
  ...plaudApi,
  ...figmaApi,
  ...supabaseApi,
  ...whatsappApi,
  ...vercelApi,
  ...canvaApi,
  ...vpsApi,
  ...bindingAccessApi,
  ...sessionAccessApi,
  ...channelsApi,
  ...signInSessionsApi,
  ...windowSessionApi,
  ...sidebarGesturesApi,
  ...connectApi,
  ...instructionsApi,
  ...webhooksApi,
  ...mcpServersApi,
  ...browserExtensionsApi,
  ...vaultApi,
}

// Only the app's own page gets the API; a frame inside it, such as an artifact, gets nothing
// and loses WebRTC (preload-parts/subframe-lock.ts).
if (process.isMainFrame) {
  const hud = process.argv.includes('--mexerica-skyberga=hud')

  if (!hud) contextBridge.exposeInMainWorld('api', api)
  if (hud || process.argv.includes('--mexerica-skyberga=app')) {
    const bridge = createSkybergaPreloadApi(ipcRenderer, true)

    if (bridge) contextBridge.exposeInMainWorld('mexericaSkyberga', bridge)
  }
  if (hud) {
    const language = process.argv.find((arg) => arg.startsWith('--mexerica-locale='))
    const dark = process.argv.find((arg) => /^--mexerica-dark=[01]$/.test(arg))

    if (language) localStorage.setItem('nuphos.locale', language.split('=')[1])
    if (dark) {
      const { document } = globalThis as unknown as { document: AppearanceDocument }
      let useDark = dark.endsWith('1')
      const apply = () =>
        document.documentElement?.setAttribute(
          'data-skyberga-app-theme',
          useDark ? 'dark' : 'light',
        )

      if (document.documentElement) apply()
      else document.addEventListener('DOMContentLoaded', apply, { once: true })
      api.onNativeThemeUpdated(({ shouldUseDarkColors }) => {
        useDark = shouldUseDarkColors
        apply()
      })
    }
  }
} else lockSubFrame()

export type API = typeof api
