import { afterAll, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

const ADMIN = '64b5f1c2e4b0a1d2c3e4f5ab'
const ADMIN_TEAM = '64b5f1c2e4b0a1d2c3e4f5ac'
const user = { id: ADMIN, email: 'admin@example.com', name: 'Admin' }
const previousTeam = config.admin.teamId

config.admin.teamId = ADMIN_TEAM
useIdentity({
  authenticateToken: async (token: string) =>
    ({
      'person-session-token': { user, sessionId: 'session-1' },
      'agent-run-token-value': { user, agentRun: true },
    })[token] as never,
  // Cookie sign-in takes sign-in sessions only (#6777): a run token is never one.
  authenticateSession: async (token: string) =>
    (token === 'person-session-token' ? { user, sessionId: 'session-1' } : null) as never,
  getTeamMembership: async (userId: string, teamId: string) =>
    (userId === ADMIN && teamId === ADMIN_TEAM ? { role: 'ADMINISTRATOR' } : null) as never,
})

const { requireAdmin } = await import('@/routes/admin/auth')

const app = new Hono()
  .use('*', requireAdmin)
  .all('*', (c) => c.text('ok'))
  .onError(errorHandler)

afterAll(() => {
  config.admin.teamId = previousTeam
})

const call = (method: string, token: string) =>
  app.request('/directory/users', { method, headers: { Cookie: `nuphos_token=${token}` } })

test('a person’s session in the admin team reads and writes admin routes', async () => {
  expect((await call('GET', 'person-session-token')).status).toBe(200)
  expect((await call('POST', 'person-session-token')).status).toBe(200)
})

test('a token minted for an agent run is not an admin session, for reads or writes', async () => {
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    expect((await call(method, 'agent-run-token-value')).status).toBe(401)
  }
})
