import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/berga/guard'

import { observerMayReach } from './boundary'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

/**
 * An agent's run token or Bot token never opens a conversation inside a reserved boundary over the
 * agent routes: the token does not say which Bot is calling, so it reaches nothing there. People and
 * the apps pass untouched.
 */
export const reservedRouteGuard: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const sessionId = c.req.param('sessionId')

  if (sessionId && isAgentCaller(c) && !(await observerMayReach('', sessionId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await next()
}
