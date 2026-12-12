import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { signNuphosToken } from '@/lib/identity/auth'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'
import { mcpResourceUrl } from '@/lib/oauth/metadata'
import { hashToken, signAccessToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { FakeCoordinationStore } from '@/lib/test/fake-coordination-store'

const USER = { id: '507f1f77bcf86cd799439011', email: 'ada@example.com', name: 'Ada' }
const AGENT = 'nup_agent-token'
const PERSONAL = 'nup_personal-token'
const store = new FakeCoordinationStore()

useDb({ db: () => ({ collection: store.collection }) })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
  getNuphosUserForCredential: async (id) => (id === USER.id ? USER : null) as never,
})

const { mcp } = await import('@/routes/mcp')

beforeEach(() => {
  store.rows = {
    cli_tokens: [
      {
        _id: new ObjectId(),
        secretHash: hashToken(AGENT),
        kind: 'agent',
        userId: USER.id,
        teamId: 't1',
        name: 'Deploy',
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

const oauthToken = () =>
  signAccessToken({
    userId: USER.id,
    clientId: 'client-1',
    resource: mcpResourceUrl(config.auth.publicBaseUrl),
    issuer: config.auth.publicBaseUrl,
    ttlSec: 3600,
  })

const callTool = async (token: string, name: string, args: Record<string, unknown>) => {
  const response = await mcp.request('/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })

  expect(response.status).toBe(200)
  const { result } = (await response.json()) as { result: { content: { text: string }[] } }

  return result.content.map((part) => part.text).join('\n')
}

const agents = [
  ['a task', () => signNuphosToken(USER.id, 60)],
  ['an agent token', () => AGENT],
] as const
const people = [
  ['the person', oauthToken],
  ['a personal token', () => PERSONAL],
] as const

describe('approving a pending tool call over REST', () => {
  const path = '/agent/conversations/s1/tool-approvals/call-1'

  test('is refused to an agent and left to the person', () => {
    expect(cliTokenDenied({ kind: 'run' }, 'POST', path)).not.toBeNull()
    expect(cliTokenDenied({ kind: 'agent' }, 'POST', path)).not.toBeNull()
    expect(cliTokenDenied({ kind: 'personal' }, 'POST', path)).toBeNull()
  })
})

describe('switching Full Access over REST', () => {
  const path = '/agent/auto-mode/bypass'

  test('is refused to an agent and left to the person', () => {
    expect(cliTokenDenied({ kind: 'run' }, 'PUT', path)).not.toBeNull()
    expect(cliTokenDenied({ kind: 'agent' }, 'PUT', path)).not.toBeNull()
    expect(cliTokenDenied({ kind: 'personal' }, 'PUT', path)).toBeNull()
    expect(cliTokenDenied({ kind: 'run' }, 'GET', path)).toBeNull()
  })
})

describe('answering a pending request with nuphos_ask', () => {
  const args = { session_id: 's1', team_id: 't1', prompt: 'approve', request_id: 'call-1' }
  const refusal = 'Only the person answers this request'

  for (const [who, token] of agents) {
    test(`is refused to ${who}`, async () => {
      expect(await callTool(token(), 'nuphos_ask', args)).toContain(refusal)
    })
  }
  for (const [who, token] of people) {
    test(`still reaches the request for ${who}`, async () => {
      expect(await callTool(token(), 'nuphos_ask', args)).not.toContain(refusal)
    })
  }
})

describe('switching Full Access with nuphos_update_session', () => {
  const args = { session_id: 's1', full_access: true }
  const refusal = 'Only the person changes Full Access'

  for (const [who, token] of agents) {
    test(`is refused to ${who}`, async () => {
      expect(await callTool(token(), 'nuphos_update_session', args)).toContain(refusal)
    })
  }
  for (const [who, token] of people) {
    test(`still reaches the session for ${who}`, async () => {
      expect(await callTool(token(), 'nuphos_update_session', args)).toContain(
        'Session not found: s1',
      )
    })
  }

  test('leaves an agent its other session settings', async () => {
    expect(
      await callTool(signNuphosToken(USER.id, 60), 'nuphos_update_session', {
        session_id: 's1',
        model: 'm',
      }),
    ).toContain('Session not found: s1')
  })
})
