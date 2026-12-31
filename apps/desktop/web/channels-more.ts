// The channel tables a first screen does not need, registered the first time one of their
// channels is called.
import { ipcMain } from 'electron'

import { cloudflareChannels } from '../electron/main/channels-cloudflare'
import { cloudflareAppsChannels } from '../electron/main/channels-cloudflare-apps'
import { agentReadChannels } from '../electron/main/channels-agent-read'
import { cloudInfraChannels } from '../electron/main/channels-cloud-infra'
import { cloudOpsChannels } from '../electron/main/channels-cloud-ops'
import { connectChannels } from '../electron/main/channels-connect'
import { instructionsChannels } from '../electron/main/channels-instructions'
import { integrationsChannels } from '../electron/main/channels-integrations'
import { mcpServersChannels } from '../electron/main/channels-mcp-servers'
import { posthogChannels } from '../electron/main/channels-posthog'
import { webhooksChannels } from '../electron/main/channels-webhooks'
import { mexericaExtraAppChannels } from '../electron/mexerica/app-channels-extra.ts'

export function registerMoreChannels() {
  const channels = {
    ...mexericaExtraAppChannels,
    ...cloudflareChannels,
    ...cloudflareAppsChannels,
    ...agentReadChannels,
    ...cloudInfraChannels,
    ...cloudOpsChannels,
    ...connectChannels,
    ...instructionsChannels,
    ...integrationsChannels,
    ...mcpServersChannels,
    ...posthogChannels,
    ...webhooksChannels,
  }

  for (const [name, handler] of Object.entries(channels)) ipcMain.handle(name, handler as never)
}
