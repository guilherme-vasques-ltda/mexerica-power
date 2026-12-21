import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/berga/guard'

import { observerMayReach } from '@/mexerica/reserved-bots/boundary'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

/**
 * An agent's run token or Bot token never opens a conversation inside a reserved boundary over the
 * agent routes: the token does not say which Bot is calling, so it reaches nothing there. People and
 * the apps pass untouched.
 */
export async function refuseAgentIntoReserved(
  c: Parameters<typeof isAgentCaller>[0],
  sessionId: string | undefined,
): Promise<void> {
  if (sessionId && isAgentCaller(c) && !(await observerMayReach('', sessionId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
}

export const reservedRouteGuard: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  await refuseAgentIntoReserved(c, c.req.param('sessionId'))
  await next()
}
