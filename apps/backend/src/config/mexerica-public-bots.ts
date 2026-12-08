import { bool, boundedInt, optional } from './env'

/** Public Bots (MEP-207): off unless set, until the owner decides who may read their chats. */
export function mexericaPublicBotsConfig() {
  return {
    /** Teammates find a person's Bot and bring it into chats without its owner. */
    enabled: bool('MEXERICA_PUBLIC_BOTS', false),
    /**
     * This server's public https:// address of /mexerica-guest-turn/mcp, which a Bot's runtime
     * reaches in a turn it runs as a guest. Unset, a Bot brought in by a teammate never answers.
     */
    guestTurnMcpUrl: optional('MEXERICA_PUBLIC_BOTS_MCP_URL'),
    /** How many guest turns each Bot runs a day (UTC), across every chat; 0 runs none. */
    dailyTurns: boundedInt('MEXERICA_PUBLIC_BOTS_DAILY_TURNS', 20, { min: 0, max: 10_000 }),
  }
}
