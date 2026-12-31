// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

import { AppError } from '@/lib/errors'
import {
  listUserSessions,
  revokeOtherUserSessions,
  revokeUserSession,
} from '@/lib/identity/sessions'
import { revokeAllMcpOAuthGrants } from '@/lib/oauth/connections'
import { markAppsSignedOut } from '@/mexerica/apps-signed-out'
import { endConnectionsOf } from '@/mexerica/external-mcp/store'
import { requireAuth } from '@/middleware/auth'

/** The account's sign-in sessions, mounted at /auth/sessions. */
export const authSessions = new Hono<{ Variables: AuthVariables }>()

/** Only a signed-in session may see or end the account's sessions, not an agent run. */
function requireSession(c: Context<{ Variables: AuthVariables }>): string {
  const sessionId = c.get('sessionId')

  if (!sessionId) throw new AppError(403, 'session_required', 'Sign in to manage your sessions')

  return sessionId
}

authSessions.get('/', requireAuth, async (c) =>
  c.json({ sessions: await listUserSessions(c.get('userId'), requireSession(c)) }),
)

// Signs out every device but this one, and every app connected through MCP: those
// belong to no device, so none of them counts as this one.
authSessions.delete('/', requireAuth, async (c) => {
  const userId = c.get('userId')
  const sessionId = requireSession(c)

  // Apps first: if this write fails, the other devices are still listed, so the
  // clients still offer to do this again.
  await revokeAllMcpOAuthGrants(userId)
  const revoked = await revokeOtherUserSessions(userId, sessionId)

  // Again after the sessions: another device may have approved an app meanwhile. The time comes
  // first, so one still on its way finds it when it opens its connection.
  await markAppsSignedOut(userId)
  await revokeAllMcpOAuthGrants(userId)

  // After the sessions: a permission given meanwhile finds its session gone and takes itself back.
  await endConnectionsOf(userId)

  return c.json({ revoked })
})

// `current` signs this client out.
authSessions.delete('/:id', requireAuth, async (c) => {
  const current = requireSession(c)
  const id = c.req.param('id') === 'current' ? current : c.req.param('id')

  if (!(await revokeUserSession(c.get('userId'), id))) {
    throw new AppError(404, 'not_found', 'No such session')
  }

  return c.body(null, 204)
})
