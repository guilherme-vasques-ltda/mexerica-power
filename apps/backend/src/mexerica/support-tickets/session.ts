import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import type { AuthVariables } from '@/lib/identity/request-variables'

/**
 * Only a person signed in to the Mexerica app: a CLI token, an agent's run token or a
 * conversation token is refused, so a Bot never sends a report on its own.
 */
export const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    if (!fromSignedInApp(c) || c.get('previewConversationOwnerUserId'))
      throw new AppError(403, 'session_required', 'Sign in to the Mexerica app to send this')
    await next()
  },
)
