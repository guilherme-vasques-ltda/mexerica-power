// Whether the plugin platform has switched this number's WhatsApp off. The number's own settings
// stay the authority; this only ever takes something away, and keeps the session and other
// numbers as they are.
import { config } from '@/config'

import { createLegacyOverlay } from '../plugins/platform/legacy-overlay'
import { WHATSAPP_ID } from '../plugins/platform/registry'
import { pluginStore } from '../plugins/platform/store'

import type { PolicyDeps } from '../plugins/platform/policy'
import type { WhatsappNumber } from './numbers'

/** True while the team, the owner, the bot or the number is switched off. */
export type Suspension = (
  number: Pick<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>,
) => Promise<boolean>

const ACTION = { operation: 'send', resource: 'WhatsApp message' } as const

export function createSuspension(options: {
  enabled: () => boolean
  store: PolicyDeps['store']
}): Suspension {
  const restricted = createLegacyOverlay({ ...options, ids: [WHATSAPP_ID], action: ACTION })

  return (number) =>
    restricted(
      {
        teamId: number.teamId,
        userId: number.ownerId,
        botId: number.botId,
        channelId: number.botId,
      },
      WHATSAPP_ID,
    )
}

export const whatsappSuspended = createSuspension({
  enabled: () => config.mexericaPluginPlatform.enabled,
  store: pluginStore,
})
