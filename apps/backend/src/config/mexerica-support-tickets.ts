import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import { bool, optional } from './env'

/**
 * Problems a person sends to the Mexerica team from a chat (MEP-991). On by default, with a switch
 * to turn it off. It only runs on the official Mexerica server with the team's destination set, so
 * a self-hosted server never offers it, even with a destination of its own.
 */
export function mexericaSupportTicketsConfig() {
  return {
    enabled: bool('MEXERICA_SUPPORT_TICKETS', true),
    moderationEnabled: bool('MEXERICA_MODERATION', true),
    publicUrl: optional('MEXERICA_PUBLIC_BACKEND_URL'),
    linear: {
      apiKey: optional('MEXERICA_SUPPORT_LINEAR_API_KEY'),
      teamId: optional('MEXERICA_SUPPORT_LINEAR_TEAM_ID'),
    },
  }
}

export type MexericaSupportTicketsSettings = ReturnType<typeof mexericaSupportTicketsConfig>

/** Whether this server answers at the official Mexerica address. */
export function isOfficialServer(publicUrl: string | undefined): boolean {
  try {
    return new URL(publicUrl ?? '').origin === OFFICIAL_API_URL
  } catch {
    return false
  }
}

/** Whether this server takes reports: on, the official server, and the team's destination set. */
export const supportTicketsAvailable = (
  settings: Pick<MexericaSupportTicketsSettings, 'enabled' | 'publicUrl' | 'linear'>,
) =>
  settings.enabled &&
  isOfficialServer(settings.publicUrl) &&
  Boolean(settings.linear.apiKey && settings.linear.teamId)
