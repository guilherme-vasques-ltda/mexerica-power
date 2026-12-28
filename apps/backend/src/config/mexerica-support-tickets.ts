import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import { bool, boundedInt, optional } from './env'

/**
 * Problems a person sends to the Mexerica team from a chat (MEP-991). On by default, with a switch
 * to turn it off. It only runs on the official Mexerica server with the team's destination set, so
 * a self-hosted server never offers it, even with a destination of its own.
 */
export function mexericaSupportTicketsConfig() {
  return {
    enabled: bool('MEXERICA_SUPPORT_TICKETS', true),
    chatEnabled: bool('MEXERICA_SUPPORT_CHAT_ENABLED', false),
    retentionMonths: boundedInt('MEXERICA_SUPPORT_CHAT_RETENTION_MONTHS', 12, { min: 1, max: 120 }),
    moderationEnabled: bool('MEXERICA_MODERATION', true),
    publicUrl: optional('MEXERICA_PUBLIC_BACKEND_URL'),
    linear: {
      apiKey: optional('MEXERICA_SUPPORT_LINEAR_API_KEY'),
      teamId: optional('MEXERICA_SUPPORT_LINEAR_TEAM_ID'),
    },
  }
}

/**
 * Whether people can write to the team in the support chat: on the official server, and only with
 * the management area open, where the team reads and answers.
 */
export const supportChatAvailable = (
  settings: Pick<MexericaSupportTicketsSettings, 'enabled' | 'chatEnabled' | 'publicUrl'>,
  gestao: { enabled: boolean; listenHost?: string; entry: unknown },
) =>
  settings.enabled &&
  settings.chatEnabled &&
  isOfficialServer(settings.publicUrl) &&
  gestao.enabled &&
  Boolean(gestao.listenHost && gestao.entry)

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
