import { bool, optional, optionalList } from './env'

/**
 * Mexerica WhatsApp by bot. Off until the area is tested for real. The WhatsApp Web client runs
 * in the separate bridge process (apps/whatsapp-bridge, GPL-3.0); this server reaches it over a
 * local socket and keeps the sealed sessions.
 */
export type MexericaWhatsappSettings = {
  enabled: boolean
  bridgeUrl: string
  bridgeToken: string | undefined
  sessionKey: string | undefined
  sessionKeyPrevious: string | undefined
  /** Runs the bot on its own runtime when WhatsApp wakes it; off until proven live. */
  runTurns?: boolean
  /** Teams whose bots run turns while `runTurns` is off: a pilot before turning them on for all. */
  turnTeams?: string[]
  /** This server's turn MCP at its public https:// address, which the bot's runtime reaches. */
  turnMcpUrl?: string
  /**
   * Keeps group messages for the owner to read even when the bot may not answer groups; the bot
   * still wakes and replies in a group only with `reply-groups`. On unless set to false.
   */
  keepGroups?: boolean
}

export function mexericaWhatsappConfig(): MexericaWhatsappSettings {
  return {
    enabled: bool('MEXERICA_WHATSAPP', false),
    bridgeUrl:
      optional('MEXERICA_WHATSAPP_BRIDGE_URL') ?? 'unix:/run/mexerica-whatsapp/bridge.sock',
    bridgeToken: optional('MEXERICA_WHATSAPP_BRIDGE_TOKEN'),
    sessionKey: optional('MEXERICA_WHATSAPP_SESSION_KEY'),
    sessionKeyPrevious: optional('MEXERICA_WHATSAPP_SESSION_KEY_PREVIOUS'),
    runTurns: bool('MEXERICA_WHATSAPP_RUN_TURNS', false),
    turnTeams: optionalList('MEXERICA_WHATSAPP_TURN_TEAMS'),
    turnMcpUrl: optional('MEXERICA_WHATSAPP_MCP_URL'),
    keepGroups: bool('MEXERICA_WHATSAPP_KEEP_GROUPS', true),
  }
}
