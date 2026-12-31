// The channel tables of the main process, registered in the page. Those that need the computer
// load too and refuse when called; the ones left out have nothing a browser could do.
import { ipcMain } from 'electron'

import { accountsChannels } from '../electron/main/channels-accounts'
import { agentChannels } from '../electron/main/channels-agent'
import { agentChannelChannels } from '../electron/main/channels-agent-channels'
import { agentReadChannels } from '../electron/main/channels-agent-read'
import { appChannels } from '../electron/main/channels-app'
import { boxChannels } from '../electron/main/channels-box'
import { cloudInfraChannels } from '../electron/main/channels-cloud-infra'
import { cloudOpsChannels } from '../electron/main/channels-cloud-ops'
import { cloudflareChannels } from '../electron/main/channels-cloudflare'
import { cloudflareAppsChannels } from '../electron/main/channels-cloudflare-apps'
import { connectChannels } from '../electron/main/channels-connect'
import { gitChannels } from '../electron/main/channels-git'
import { instructionsChannels } from '../electron/main/channels-instructions'
import { integrationsChannels } from '../electron/main/channels-integrations'
import { mcpServersChannels } from '../electron/main/channels-mcp-servers'
import { monitoringChannels } from '../electron/main/channels-monitoring'
import { posthogChannels } from '../electron/main/channels-posthog'
import { teamChannels } from '../electron/main/channels-team'
import { webhooksChannels } from '../electron/main/channels-webhooks'
import { mexericaAgentChannels } from '../electron/mexerica/agent-channels'
import { mexericaChannels } from '../electron/mexerica/main-channels'
import { reportWindowSurface, windowSurfaceChannels } from './window-surface.ts'

/** What the computer answers in the Desktop, answered by the page. */
const webChannels = {
  'app:getVersion': () => 'web',
  'app:getPlatform': () => 'linux',
  'app:setNativeTheme': () => undefined,
  'app:setLocale': () => undefined,
  'app:setDockBadge': (_e: unknown, count: number) => {
    document.title = count > 0 ? `(${String(count)}) Mexerica` : 'Mexerica'
  },
  'app:openExternal': (_e: unknown, url: string) => {
    if (/^https?:/u.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
  },
  ...windowSurfaceChannels,
  'window:take-page': () => null,
  // No page of the computer's own browser to show.
  'browser:live': () => ({ tabs: [] }),
}

const channels = {
  ...appChannels,
  ...mexericaChannels,
  ...mexericaAgentChannels,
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
  ...boxChannels,
  ...webChannels,
}

for (const [name, handler] of Object.entries(channels)) ipcMain.handle(name, handler as never)
ipcMain.on('window-session:report-surface', reportWindowSurface)
