// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { hashToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { requireAuth } from '@/middleware/auth/core'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

useReservedBoundary(noReservedBots)

const user = { id: '507f1f77bcf86cd799439011', email: 'person@example.test', name: 'Fixture' }
const sessionId = '64b7f0c2a1b2c3d4e5f60001'
const route = `/teams/${user.id}/mcp-servers`
const item = `${route}/${sessionId}`
const now = new Date('2026-12-15T12:00:00Z').getTime()
const windowMs = 10 * 60 * 1000
let mfa: boolean
let verified: Date | undefined
let signedIn: Date

useIdentity({
  authenticateToken: (token: string) => ({
    user,
    cacheHit: false,
    provider: 'nuphos',
    ...(token === 'session' ? { sessionId } : {}),
    ...(token === 'run' ? { agentRun: true, sessionId } : {}),
  }),
  getNuphosUserForCredential: () => user,
})

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: { secretHash?: string }) => {
        if (name === 'users') return { mfa }
        if (name === 'user_sessions') return { createdAt: signedIn, verifiedAt: verified }
        if (name === 'cli_tokens')
          return {
            _id: new ObjectId(sessionId),
            kind: filter.secretHash === hashToken('nup_fixture_agent') ? 'agent' : 'personal',
            createdAt: new Date(now),
            lastUsedAt: new Date(),
          }

        throw new Error('Unexpected synthetic collection')
      },
    }),
  }),
})

const app = new Hono().onError(errorHandler).use('*', requireAuth)

app.on(['POST', 'PATCH', 'GET'], [route, item], (c) => c.json({ allowed: true }))

const call = (method: string, path: string, token = 'session') =>
  app.request(path, { method, headers: { Authorization: `Bearer ${token}` } })

beforeEach(() => {
  mfa = false
  verified = undefined
  signedIn = new Date(now - windowMs)
})

test.each([
  ['POST', route],
  ['PATCH', item],
])(
  '%s reuses the existing MFA challenge and its 10-minute boundary without challenging non-MFA clients',
  async (method, path) => {
    using clock = spyOn(Date, 'now')

    clock.mockReturnValue(now)
    expect(await (await call(method, path)).json()).toEqual({ allowed: true })
    mfa = true
    const stale = await call(method, path)

    expect(stale.status).toBe(403)
    expect(await stale.json()).toMatchObject({
      error: { code: 'reauth_required', details: { method: 'mfa' } },
    })

    verified = new Date(now - windowMs + 1)
    expect((await call(method, path)).status).toBe(200)
    verified = undefined
    signedIn = new Date(now)
    expect((await call(method, path)).status).toBe(200)
  },
)

test.each(['legacy-token', 'run', 'nup_fixture', 'nup_fixture_agent'])(
  '%s cannot register or edit an MCP server, even without MFA',
  async (token) => {
    expect((await call('POST', route, token)).status).toBe(403)
    expect((await call('PATCH', item, token)).status).toBe(403)
  },
)

test('reads stay available to signed-in people and conversation credentials cannot write', async () => {
  expect((await call('GET', route)).status).toBe(200)
  expect(conversationTeamApiRoute('POST', '/mcp-servers')).toBeNull()
  expect(conversationTeamApiRoute('PATCH', `/mcp-servers/${sessionId}`)).toBeNull()
})
