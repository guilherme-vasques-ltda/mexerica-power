// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { inTokenTeamScope } from '@/lib/identity/token-team-scope'
import { mcpResourceUrl } from '@/lib/oauth/metadata'
import { hashToken, signAccessToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { FakeCoordinationStore } from '@/lib/test/fake-coordination-store'
import { responseCompression } from '@/middleware/compression'

const REFUSED_ID = '507f1f77bcf86cd799439012'
const USER = { id: '507f1f77bcf86cd799439011', email: 'ada@example.com', name: 'Ada' }
const BOT = 'nup_bot-token'
const PERSONAL = 'nup_personal-token'
const BOUND = 'nup_bound-token'
const store = new FakeCoordinationStore()
const credentialChecks: { id: string; issuedAt: Date }[] = []
let teamsGate: Promise<void> | undefined

useDb({ db: () => ({ collection: store.collection }) })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
  getNuphosUserForCredential: async (id, issuedAt) => {
    credentialChecks.push({ id, issuedAt })

    return (id === USER.id ? USER : null) as never
  },
  // The real list drops teams outside an agent token's scope the same way.
  getMyTeams: async () => {
    await teamsGate

    return [
      { id: 't1', name: 'One' },
      { id: 't2', name: 'Two' },
    ].filter((team) => inTokenTeamScope(team.id)) as never
  },
})

const { createMcpRoutes, mcp } = await import('./mcp')

const callMcp = (token: string, method: string, params?: Record<string, unknown>) =>
  mcp.request('/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
  })

const listTeams = (token: string) =>
  callMcp(token, 'tools/call', { name: 'nuphos_list_teams', arguments: {} })

const teamIds = async (response: Response) => {
  const { result } = (await response.json()) as {
    result: { structuredContent: { teams: { team_id: string }[] } }
  }

  return result.structuredContent.teams.map((team) => team.team_id)
}

beforeEach(() => {
  teamsGate = undefined
  store.rows = {
    cli_tokens: [
      {
        _id: new ObjectId(),
        secretHash: hashToken(BOT),
        kind: 'agent',
        userId: USER.id,
        teamId: 't1',
        name: 'Deploy Bot',
        createdAt: new Date(),
      },
      {
        _id: new ObjectId(),
        secretHash: hashToken(BOUND),
        kind: 'agent',
        userId: USER.id,
        teamId: 't1',
        botSessionId: 'bot-a',
        name: 'Script',
        createdAt: new Date(),
      },
      {
        _id: new ObjectId(),
        secretHash: hashToken(PERSONAL),
        kind: 'personal',
        userId: USER.id,
        name: 'laptop',
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      },
    ],
  }
})

test("a Bot's agent token signs in to /mcp and reaches its own team only", async () => {
  const response = await listTeams(BOT)

  expect(response.status).toBe(200)
  expect(await teamIds(response)).toEqual(['t1'])
})

test('a slow external call sends a space before its scoped JSON result', async () => {
  const gate = Promise.withResolvers<void>()
  const app = new Hono().use('*', responseCompression()).route('/mcp', createMcpRoutes(20))

  teamsGate = gate.promise
  try {
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${BOT}`,
        'Content-Type': 'application/json',
        'Accept-Encoding': 'gzip',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'nuphos_list_teams', arguments: {} },
      }),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('content-encoding')).toBeNull()
    expect(response.headers.get('x-accel-buffering')).toBe('no')
    const reader = response.clone().body!.getReader()

    expect(new TextDecoder().decode((await reader.read()).value)).toBe(' ')
    void reader.cancel()
    gate.resolve()
    expect(await teamIds(response)).toEqual(['t1'])
  } finally {
    gate.resolve()
  }
})

test("a token bound to one Bot cannot use /mcp, only its Bot's channels", async () => {
  store.rows.agent_conversations = [
    { sessionId: 'bot-a', userId: USER.id, teamId: 't1', avatar: 'x' },
  ]
  const response = await listTeams(BOUND)

  expect(response.status).toBe(403)
  expect(((await response.json()) as { error: string }).error).toBe('insufficient_scope')
})

test('only admitted connections receive the legacy MCP introduction', async () => {
  for (const token of [PERSONAL, BOT]) {
    const response = await callMcp(token, 'initialize')

    expect(response.status).toBe(200)
    const { result } = (await response.json()) as { result: { instructions: string } }

    expect(result.instructions).toContain('nuphos_list_sessions')
    expect(result.instructions).toContain('parent_session_id')
    expect(result.instructions).not.toContain('request_id')
  }
  const denied = await callMcp(BOUND, 'initialize')

  expect(denied.status).toBe(403)
  expect(await denied.json()).not.toHaveProperty('result')
})

test('a personal CLI token acts as its person', async () => {
  expect(await teamIds(await listTeams(PERSONAL))).toEqual(['t1', 't2'])
})

test('an OAuth access token acts as its person only while the account stands', async () => {
  const accessToken = (userId: string) =>
    signAccessToken({
      approvedAt: new Date(),
      grantId: '',
      userId,
      clientId: 'mcp_client',
      resource: mcpResourceUrl(config.auth.publicBaseUrl),
      issuer: config.auth.publicBaseUrl,
      ttlSec: 60,
    })

  expect(await teamIds(await listTeams(accessToken(USER.id)))).toEqual(['t1', 't2'])

  // Deleted, or signed out everywhere since the token was issued.
  const response = await listTeams(accessToken('507f1f77bcf86cd799439012'))

  expect(response.status).toBe(401)
  expect(response.headers.get('WWW-Authenticate')).toContain('error="invalid_token"')
})

test('an unknown or revoked CLI token gets the OAuth challenge', async () => {
  store.rows.cli_tokens = []
  const response = await listTeams(BOT)

  expect(response.status).toBe(401)
  expect(response.headers.get('WWW-Authenticate')).toContain('error="invalid_token"')
})

const oauthToken = (userId: string) =>
  signAccessToken({
    approvedAt: new Date(),
    grantId: '',
    userId,
    clientId: 'client-1',
    resource: mcpResourceUrl(config.auth.publicBaseUrl),
    issuer: config.auth.publicBaseUrl,
    ttlSec: 3600,
  })

describe('an MCP OAuth token already issued', () => {
  test('still works for a personal address', async () => {
    const response = await listTeams(oauthToken(USER.id))

    expect(response.status).toBe(200)
    expect(await teamIds(response)).toEqual(['t1', 't2'])
  })

  test('checks the approval second conservatively against the account cutoff', async () => {
    const token = oauthToken(USER.id)
    const issued = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as {
      iat: number
    }

    credentialChecks.length = 0
    await listTeams(token)
    expect(credentialChecks).toEqual([{ id: USER.id, issuedAt: new Date((issued.iat - 1) * 1000) }])
  })

  test('is refused once the account fails the same check as a session token', async () => {
    const response = await listTeams(oauthToken(REFUSED_ID))

    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toContain('error="invalid_token"')
  })
})
