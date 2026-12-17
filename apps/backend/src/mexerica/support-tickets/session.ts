import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

/**
 * Only a person signed in to the Mexerica app: a CLI token, an agent's run token or a
 * conversation token is refused, so a Bot never sends a report on its own.
 */
export const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    if (
      !c.get('sessionId') ||
      c.get('cliToken') ||
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId')
    )
      throw new AppError(403, 'session_required', 'Sign in to the Mexerica app to send this')
    await next()
  },
)

/** The same, for a route mounted outside the authenticated routers. */
export const signedInApp: MiddlewareHandler<{ Variables: AuthVariables }> = (c, next) =>
  requireAuth(c, () => requireSignedInPerson(c, next).then(() => undefined))
