import { bool, optional, optionalList } from './env'

/**
 * Mexerica WhatsApp by bot. Off until the area is tested for real.
 *
 * Two places a number can live, per bot (MEP-397): the bridge component on the bot's own
 * computer (`host`, over the device tunnel — the session never leaves that computer), or the
 * separate bridge process beside this server (`server`, over the local socket, sealed
 * sessions kept here). `MEXERICA_WHATSAPP_HOST` turns the host way on; without it every
 * number keeps the server way, so an older deployment is untouched.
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
  /** On: bots pair and run their bridge on their owner's computer, over the device tunnel. */
  host?: boolean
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
    host: bool('MEXERICA_WHATSAPP_HOST', false),
  }
}
