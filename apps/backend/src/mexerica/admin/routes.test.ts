import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import type * as dbActual from '@/lib/db'
import type { AdminVars } from '@/routes/admin/auth'

const OUTSIDER = '64b5f1c2e4b0a1d2c3e4f5aa'
let written: Record<string, unknown>[] = []

useDb({
  db: (() => ({
    collection: () => ({
      createIndex: async () => 'at_1',
      insertOne: async (row: Record<string, unknown>) => {
        written.push(row)

        return { acknowledged: true }
      },
    }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({
  authenticateToken: async (token: string) =>
    token === 'outsider-session-token'
      ? ({ user: { id: OUTSIDER, email: 'outsider@example.com', name: 'Outsider' } } as never)
      : null,
  authenticateSession: async (token: string) =>
    token === 'outsider-session-token'
      ? ({
          user: { id: OUTSIDER, email: 'outsider@example.com', name: 'Outsider' },
          sessionId: 'session-1',
        } as never)
      : null,
  getTeamMembership: async () => null,
})

const { requireAdmin } = await import('@/routes/admin/auth')
const { registerMexericaAdminRoutes } = await import('./routes')

const ROUTES = [
  '/mexerica/summary',
  '/mexerica/usage',
  '/mexerica/metering',
  '/mexerica/accounts',
  '/mexerica/audit',
]

beforeEach(() => {
  written = []
})

function gated() {
  const app = new Hono<{ Variables: AdminVars }>()

  app.use('*', requireAdmin)
  registerMexericaAdminRoutes(app)
  app.onError(errorHandler)

  return app
}

/** The admin check already passed: what the record keeps of each kind of call. */
function admitted() {
  const app = new Hono<{ Variables: AdminVars }>()

  app.use('*', async (c, next) => {
    c.set('adminUserId', 'admin-1')
    await next()
  })
  registerMexericaAdminRoutes(app)
  app.get('/session', (c) => c.json({ userId: 'admin-1' }))
  app.get('/directory/users/:id', (c) => c.json({ id: c.req.param('id') }))
  app.get('/broken', () => {
    throw new AppError(404, 'not_found', 'User not found')
  })
  app.onError(errorHandler)

  return app
}

test('every panel route refuses a caller with no session', async () => {
  for (const route of ROUTES) {
    expect((await gated().request(route)).status).toBe(401)
  }
  expect(written).toEqual([])
})

test('every panel route refuses a signed-in person outside the admin team', async () => {
  for (const route of ROUTES) {
    const response = await gated().request(route, {
      headers: { Cookie: 'nuphos_token=outsider-session-token' },
    })

    expect(response.status).toBe(403)
  }
  expect(written).toEqual([])
})

test('an admin read is recorded with its path and status, never its query', async () => {
  const response = await admitted().request('/directory/users/u1?q=someone%40example.com')

  expect(response.status).toBe(200)
  expect(written).toHaveLength(1)
  expect(written[0]).toMatchObject({
    adminUserId: 'admin-1',
    method: 'GET',
    path: '/directory/users/u1',
    status: 200,
  })
  expect(JSON.stringify(written[0])).not.toContain('example.com')
})

test('a refused admin call is recorded with the status it got', async () => {
  expect((await admitted().request('/broken')).status).toBe(404)
  expect(written).toMatchObject([{ path: '/broken', status: 404 }])
})

test('the visibility check is not recorded', async () => {
  expect((await admitted().request('/session')).status).toBe(200)
  expect(written).toEqual([])
})

test('a bad month or page size is refused before any read', async () => {
  expect((await admitted().request('/mexerica/usage?month=2026-13')).status).toBe(400)
  expect((await admitted().request('/mexerica/usage?month=../x')).status).toBe(400)
  expect((await admitted().request('/mexerica/metering?month=2026-00')).status).toBe(400)
  expect((await admitted().request('/mexerica/audit?limit=0')).status).toBe(400)
  expect((await admitted().request('/mexerica/audit?limit=abc')).status).toBe(400)
})

test('a bad sort or order for the accounts list is refused before any read', async () => {
  expect((await admitted().request('/mexerica/accounts?sort=passwordHash')).status).toBe(400)
  expect((await admitted().request('/mexerica/accounts?order=sideways')).status).toBe(400)
  expect((await admitted().request('/mexerica/accounts?limit=0')).status).toBe(400)
})
