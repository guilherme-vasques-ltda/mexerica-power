import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { requireRecentVerification } from '@/lib/identity/step-up'
import {
  completeGoogleLink,
  googleLinkStatus,
  startGoogleLink,
  unlinkGoogle,
} from '@/mexerica/google-link'
import { requireAuth } from '@/middleware/auth'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** Connect or disconnect Google on the signed-in account, mounted at /auth/social/google/link. */
export const googleLink = new Hono<{ Variables: AuthVariables }>()

/** Only a recent sign-in session may change how the account signs in, never an agent run. */
async function recentSession(c: Context<{ Variables: AuthVariables }>) {
  const sessionId = c.get('sessionId')

  if (!sessionId) throw new AppError(403, 'session_required', 'Sign in to manage this account')
  await requireRecentVerification(c.get('userId'), sessionId, true)

  return sessionId
}

googleLink.get('/', requireAuth, async (c) => c.json(await googleLinkStatus(c.get('userId'))))

googleLink.post('/start', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { handle?: unknown } | null

  return c.json(await startGoogleLink(c.get('userId'), await recentSession(c), body?.handle))
})

googleLink.post('/complete', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  return c.json(await completeGoogleLink(c.get('userId'), await recentSession(c), body ?? {}))
})

googleLink.delete('/', requireAuth, async (c) =>
  c.json(await unlinkGoogle(c.get('userId'), await recentSession(c))),
)
