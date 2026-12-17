import { bool, optional } from './env'

/**
 * Problems a person sends to the Mexerica team from a chat (MEP-991). On by default, with a switch
 * to turn it off. It only runs where the team's destination is set, so a self-hosted server, which
 * has none, never offers it.
 */
export function mexericaSupportTicketsConfig() {
  return {
    enabled: bool('MEXERICA_SUPPORT_TICKETS', true),
    linear: {
      apiKey: optional('MEXERICA_SUPPORT_LINEAR_API_KEY'),
      teamId: optional('MEXERICA_SUPPORT_LINEAR_TEAM_ID'),
    },
  }
}

export type MexericaSupportTicketsSettings = ReturnType<typeof mexericaSupportTicketsConfig>

/** Whether this server takes reports: on, and with the team's destination set. */
export const supportTicketsAvailable = (settings: MexericaSupportTicketsSettings) =>
  settings.enabled && Boolean(settings.linear.apiKey && settings.linear.teamId)
