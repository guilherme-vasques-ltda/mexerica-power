import { afterAll, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

const ADMIN = '64b5f1c2e4b0a1d2c3e4f5ab'
const ADMIN_TEAM = '64b5f1c2e4b0a1d2c3e4f5ac'
const user = { id: ADMIN, email: 'admin@example.com', name: 'Admin' }
const previousTeam = config.admin.teamId
const member = { now: true }

config.admin.teamId = ADMIN_TEAM
const identities: Record<string, { sessionId?: string; agentRun?: true }> = {
  'person-session-token': { sessionId: 'session-1' },
  'agent-run-token-value': { agentRun: true },
}

useIdentity({
  authenticateToken: async (token: string) =>
    (identities[token] ? { user, ...identities[token] } : null) as never,
  authenticateSession: async (token: string) =>
    (identities[token]?.sessionId ? { user, ...identities[token] } : null) as never,
  getTeamMembership: async (userId: string, teamId: string) =>
    (userId === ADMIN && teamId === ADMIN_TEAM && member.now
      ? { role: 'ADMINISTRATOR' }
      : null) as never,
})

const { requireAdmin } = await import('@/routes/admin/auth')

const app = new Hono()
  .use('*', requireAdmin)
  .all('*', (c) => c.text('ok'))
  .onError(errorHandler)

afterAll(() => {
  config.admin.teamId = previousTeam
})

const call = (method: string, token: string, site?: string) =>
  app.request('/directory/users', {
    method,
    headers: { Cookie: `nuphos_token=${token}`, ...(site ? { 'Sec-Fetch-Site': site } : {}) },
  })

test('a person’s session in the admin team reads and writes admin routes', async () => {
  expect((await call('GET', 'person-session-token')).status).toBe(200)
  expect((await call('POST', 'person-session-token')).status).toBe(200)
})

test('a token minted for an agent run is not an admin session, for reads or writes', async () => {
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    expect((await call(method, 'agent-run-token-value')).status).toBe(401)
  }
})

test('someone removed from the admin team loses access on their very next request', async () => {
  expect((await call('GET', 'person-session-token')).status).toBe(200)
  member.now = false
  try {
    expect((await call('GET', 'person-session-token')).status).toBe(403)
  } finally {
    member.now = true
  }
  expect((await call('GET', 'person-session-token')).status).toBe(200)
})

test('a write from another page, a sibling subdomain included, is refused; reads are not', async () => {
  for (const site of ['cross-site', 'same-site']) {
    expect((await call('POST', 'person-session-token', site)).status).toBe(403)
    expect((await call('GET', 'person-session-token', site)).status).toBe(200)
  }
  for (const site of ['same-origin', 'none']) {
    expect((await call('POST', 'person-session-token', site)).status).toBe(200)
  }
})
