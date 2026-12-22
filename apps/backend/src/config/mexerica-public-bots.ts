import { bool, boundedInt, optional } from './env'

/**
 * Public Bots (MEP-207): on unless turned off. A guest turn's runtime reaches this server over
 * https://, so a server without such an address keeps them off.
 */
export function mexericaPublicBotsConfig() {
  const server = optional('MEXERICA_PUBLIC_BACKEND_URL')?.replace(/\/+$/, '')
  const guestTurnMcpUrl =
    optional('MEXERICA_PUBLIC_BOTS_MCP_URL') ?? (server && `${server}/mexerica-guest-turn/mcp`)

  return {
    /** Teammates find a person's Bot and bring it into chats without its owner. */
    enabled: bool('MEXERICA_PUBLIC_BOTS', true) && Boolean(guestTurnMcpUrl?.startsWith('https://')),
    /**
     * This server's public https:// address of /mexerica-guest-turn/mcp, which a Bot's runtime
     * reaches in a turn it runs as a guest; by default under this server's public address.
     */
    guestTurnMcpUrl,
    /** How many guest turns each Bot runs a day (UTC), across every chat; 0 runs none. */
    dailyTurns: boundedInt('MEXERICA_PUBLIC_BOTS_DAILY_TURNS', 20, { min: 0, max: 10_000 }),
  }
}
