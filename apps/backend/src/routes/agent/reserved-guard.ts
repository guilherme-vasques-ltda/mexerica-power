import { AppError } from '@/lib/errors'

import { callerMayReach } from '@/mexerica/reserved-bots/caller'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

/**
 * An agent never opens a conversation inside a reserved boundary it is not part of: a Bot token is
 * the Bot it is bound to, a run names no Bot and so reaches nothing there. People and the apps pass
 * untouched. Call it with the id of the conversation the route has resolved.
 */
export async function refuseAgentIntoReserved(
  c: Parameters<typeof callerMayReach>[0],
  sessionId: string | undefined,
): Promise<void> {
  if (!(await callerMayReach(c, sessionId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
}

export const reservedRouteGuard: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  await refuseAgentIntoReserved(c, c.req.param('sessionId'))
  await next()
}
