import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { inTokenTeamScope } from '@/lib/identity/token-team-scope'
import { mcpResourceUrl } from '@/lib/oauth/metadata'
import { hashToken, signAccessToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { FakeCoordinationStore } from '@/lib/test/fake-coordination-store'

const REFUSED_ID = '507f1f77bcf86cd799439012'
const USER = { id: '507f1f77bcf86cd799439011', email: 'ada@example.com', name: 'Ada' }
const BOT = 'nup_bot-token'
const PERSONAL = 'nup_personal-token'
const BOUND = 'nup_bound-token'
const store = new FakeCoordinationStore()
const credentialChecks: { id: string; issuedAt: Date }[] = []

useDb({ db: () => ({ collection: store.collection }) })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
  getNuphosUserForCredential: async (id, issuedAt) => {
    credentialChecks.push({ id, issuedAt })

    return (id === USER.id ? USER : null) as never
  },
  // The real list drops teams outside an agent token's scope the same way.
  getMyTeams: async () =>
    [
      { id: 't1', name: 'One' },
      { id: 't2', name: 'Two' },
    ].filter((team) => inTokenTeamScope(team.id)) as never,
})

const { mcp } = await import('./mcp')

const listTeams = (token: string) =>
  mcp.request('/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'nuphos_list_teams', arguments: {} },
    }),
  })

const teamIds = async (response: Response) => {
  const { result } = (await response.json()) as {
    result: { structuredContent: { teams: { team_id: string }[] } }
  }

  return result.structuredContent.teams.map((team) => team.team_id)
}

beforeEach(() => {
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

test("a token bound to one Bot reaches its Bot's tools, and only while that Bot is live", async () => {
  store.rows.agent_conversations = [
    { sessionId: 'bot-a', userId: USER.id, teamId: 't1', avatar: 'x' },
  ]
  expect(await teamIds(await listTeams(BOUND))).toEqual(['t1'])

  store.rows.agent_conversations = [
    { sessionId: 'bot-a', userId: USER.id, teamId: 't1', avatar: 'x', archivedAt: new Date() },
  ]
  const response = await listTeams(BOUND)

  expect(response.status).toBe(403)
  expect(((await response.json()) as { error: string }).error).toBe('bot_unavailable')
})

test('a token bound to one Bot is refused tools that would widen it', async () => {
  store.rows.agent_conversations = [
    { sessionId: 'bot-a', userId: USER.id, teamId: 't1', avatar: 'x' },
  ]
  const response = await mcp.request('/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${BOUND}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'nuphos_update_credentials', arguments: {} },
    }),
  })
  const { result } = (await response.json()) as {
    result: { isError: boolean; content: { text: string }[] }
  }

  expect(result.isError).toBe(true)
  expect(result.content[0]?.text).toBe('Unknown tool: nuphos_update_credentials')
})

test('a token bound to one Bot cannot subscribe to a session outside its Bot', async () => {
  store.rows.agent_conversations = [
    { sessionId: 'bot-a', userId: USER.id, teamId: 't1', avatar: 'x' },
    { sessionId: 'other', userId: USER.id, teamId: 't1', messageCount: 1 },
  ]
  const response = await mcp.request('/?session_id=other', {
    headers: { Authorization: `Bearer ${BOUND}` },
  })

  expect(response.status).toBe(404)
  expect(((await response.json()) as { error: { message: string } }).error.message).toBe(
    'Session not found.',
  )
})

test('a personal CLI token acts as its person', async () => {
  expect(await teamIds(await listTeams(PERSONAL))).toEqual(['t1', 't2'])
})

test('an unknown or revoked CLI token gets the OAuth challenge', async () => {
  store.rows.cli_tokens = []
  const response = await listTeams(BOT)

  expect(response.status).toBe(401)
  expect(response.headers.get('WWW-Authenticate')).toContain('error="invalid_token"')
})

const oauthToken = (userId: string) =>
  signAccessToken({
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

  test('is checked against the moment it was issued, so a revoked session cut-off applies', async () => {
    const token = oauthToken(USER.id)
    const issued = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as {
      iat: number
    }

    credentialChecks.length = 0
    await listTeams(token)
    expect(credentialChecks).toEqual([{ id: USER.id, issuedAt: new Date(issued.iat * 1000) }])
  })

  test('is refused once the account fails the same check as a session token', async () => {
    const response = await listTeams(oauthToken(REFUSED_ID))

    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toContain('error="invalid_token"')
  })
})
