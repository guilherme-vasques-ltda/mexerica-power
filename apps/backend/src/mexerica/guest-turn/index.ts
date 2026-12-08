// Public Bots' guest turns (MEP-207): see turn.ts.
import { config } from '@/config'

import { turnMcpUrlOk } from '../whatsapp/wake-turn'

import { createGuestTurnRoutes } from './mcp'

/** The guest turn's MCP, which a Bot's runtime reaches; it answers only while they can run. */
export function createPublicBotsGuestTurnRoutes(settings = config.mexericaPublicBots) {
  return createGuestTurnRoutes(
    () => settings.enabled && turnMcpUrlOk(settings.guestTurnMcpUrl ?? ''),
  )
}
