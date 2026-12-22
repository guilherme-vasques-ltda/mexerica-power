import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'

import type { AuthVariables } from '@/middleware/auth'

export type KeyOwnerEnv = { Variables: AuthVariables }

/**
 * The person themself: an app session or their own personal CLI token. A Bot, a Bot's token or a
 * task cannot, so only the person sees or removes their saved keys.
 */
export const requireKeyOwner = createMiddleware<KeyOwnerEnv>(async (c, next) => {
  const cli = c.get('cliToken')
  const own = cli
    ? cli.kind === 'personal' && !cli.botSessionId && !c.get('agentRun')
    : Boolean(c.get('sessionId')) && !c.get('agentRun')

  if (!own) throw new AppError(403, 'session_required', 'Open the app to use voice')
  await next()
})
