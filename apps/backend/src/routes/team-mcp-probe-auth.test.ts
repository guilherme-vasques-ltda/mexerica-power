// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { hashToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { createTeamMcpServersRoutes } from './team-mcp-servers'

import type { McpProbeInput } from '@/lib/mcp/probe'

process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = 'b'.repeat(64)

const userId = '507f1f77bcf86cd799439011'
const teamId = '507f1f77bcf86cd799439022'
const serverId = '64b7f0c2a1b2c3d4e5f60099'
const sessionId = '64b7f0c2a1b2c3d4e5f60001'
const SECRET = 'Bearer saved-admin-secret-774'
const SERVER_URL = 'https://mcp.example.com/mcp'

let serverLookups = 0
const probeCalls: McpProbeInput[] = []

useIdentity({
  authenticateToken: (token: string) => ({
    user: { id: userId, email: 'admin@example.test', name: 'Admin' },
    cacheHit: false,
    provider: 'nuphos',
    ...(token === 'session' ? { sessionId } : {}),
    ...(token === 'run' ? { agentRun: true, sessionId } : {}),
  }),
  getNuphosUserForCredential: () => ({ id: userId, email: 'admin@example.test', name: 'Admin' }),
  getTeamMembership: () => ({ role: 'ADMINISTRATOR', team: {} }),
})

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: { secretHash?: string }) => {
        if (name === 'cli_tokens') {
          return {
            _id: new ObjectId(sessionId),
            userId,
            kind: filter.secretHash === hashToken('nup_fixture_agent') ? 'agent' : 'personal',
            createdAt: new Date(),
            lastUsedAt: new Date(),
          }
        }
        if (name === 'team_mcp_servers') {
          serverLookups += 1

          return {
            _id: new ObjectId(serverId),
            teamId,
            name: 'Homelab',
            url: SERVER_URL,
            headers: [{ name: 'Authorization', value: encryptCustomMcpSecret(SECRET) }],
            createdBy: userId,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        }

        return null
      },
      updateOne: () => Promise.resolve({ modifiedCount: 1 }),
    }),
  }),
})

const app = new Hono().onError(errorHandler).use('*', requireAuth)

app.use('/teams/:teamId/*', requireTeamMember())
app.route(
  '/teams/:teamId/mcp-servers',
  createTeamMcpServersRoutes({
    probe: (input) => {
      probeCalls.push(input)

      return Promise.resolve({
        ok: true,
        status: 'ok',
        latencyMs: 15,
        tools: [{ name: 'ping' }],
        toolCount: 1,
      })
    },
  }),
)

const callProbe = (token: string) =>
  app.request(`/teams/${teamId}/mcp-servers/probe`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      serverId,
      url: SERVER_URL,
      headers: [{ name: 'Authorization' }],
    }),
  })

beforeEach(() => {
  serverLookups = 0
  probeCalls.length = 0
})

test('interactive signed-in admin session can probe using saved headers', async () => {
  const res = await callProbe('session')
  const raw = await res.text()

  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(serverLookups).toBe(1)
  expect(probeCalls).toEqual([
    {
      url: SERVER_URL,
      headers: [{ name: 'Authorization', value: SECRET }],
    },
  ])
  expect(raw).not.toContain(SECRET)
})

test.each(['nup_fixture', 'nup_fixture_agent', 'run', 'legacy-token'])(
  '%s cannot trigger MCP probe or decrypt saved credentials',
  async (token) => {
    const res = await callProbe(token)
    const raw = await res.text()

    expect(res.status).toBe(403)
    expect(serverLookups).toBe(0)
    expect(probeCalls).toHaveLength(0)
    expect(raw).not.toContain(SECRET)
  },
)
