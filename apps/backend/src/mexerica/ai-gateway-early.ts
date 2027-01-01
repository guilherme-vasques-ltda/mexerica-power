import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'

import { mayStartMexericaAiTurn, offeredModels } from './ai-gateway-turn'

import type { MexericaAiRoute } from '@/config/mexerica-ai-gateway'

/**
 * The runtime env of an agent started ahead of its turn: the route names without a token, so it can
 * spend nothing until the turn brings one. Started without them, it would answer that turn signed out.
 */
export async function withMexericaAiModels<T extends { runtimeEnv?: Record<string, string> }>(
  access: T,
  turn: Parameters<typeof mayStartMexericaAiTurn>[0],
  mayStart: (of: typeof turn) => Promise<boolean> = mayStartMexericaAiTurn,
  routes: readonly MexericaAiRoute[] = config.mexericaAiGateway.routes,
): Promise<T> {
  const chats = chatRoutes(routes)

  if (!access.runtimeEnv || !chats.length) return access
  if (!(await mayStart(turn).catch(() => false))) return access

  return { ...access, runtimeEnv: { ...access.runtimeEnv, ...offeredModels(chats) } }
}
