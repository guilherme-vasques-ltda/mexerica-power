// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { listConnections } from '@/lib/oauth/connection-list'
import { endConnection } from '@/lib/oauth/connections'
import { requireAuth } from '@/middleware/auth'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** The AI tools the account is connected to over MCP, mounted at /auth/mcp-connections. */
const router = new Hono<{ Variables: AuthVariables }>()

export { router as authMcpConnections }

/** Only the person's own signed-in session, as for /auth/sessions. */
function requireSession(c: Context<{ Variables: AuthVariables }>): void {
  if (!c.get('sessionId')) {
    throw new AppError(403, 'session_required', 'Sign in to manage your connected AI tools')
  }
}

router.get('/', requireAuth, async (c) => {
  requireSession(c)

  return c.json({ connections: await listConnections(c.get('userId')) })
})

router.delete('/:id', requireAuth, async (c) => {
  requireSession(c)
  if (!(await endConnection(c.get('userId'), c.req.param('id')))) {
    throw new AppError(404, 'not_found', 'No such connection')
  }

  return c.body(null, 204)
})
