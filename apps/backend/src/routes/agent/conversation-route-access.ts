// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

/**
 * Require current membership for the conversation's stored team before its route runs.
 * A Bot's own token may still read and post to an external record in its team.
 */
export const requireConversationRouteAccess: MiddlewareHandler<{
  Variables: AuthVariables
}> = async (c, next) => {
  const sessionId = c.req.param('sessionId')
  const conversation = sessionId ? await getConversationBySessionId(sessionId) : null

  if (
    (conversation?.external && !c.get('cliToken')?.botSessionId) ||
    (conversation?.teamId && !(await getTeamMembership(c.get('userId'), conversation.teamId)))
  ) {
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  await next()
}
