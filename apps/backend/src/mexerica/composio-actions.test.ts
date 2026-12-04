import { expect, test } from 'bun:test'

import { signClaims } from '@/lib/claude-code-preview/mcp-token'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'

import { catalogConnectionKey, classifyTool, resolveCatalogBot } from './composio-actions'
import { connectionRef } from './connection-policy'

let revoked = false
let member = true
let conversation: Record<string, unknown> | null = null
let freshChecks: boolean[] = []

useTokenRevocation({
  isTokenRevoked: (_claims: unknown, fresh?: boolean) => {
    freshChecks.push(fresh === true)

    return Promise.resolve(revoked)
  },
})
useIdentity({
  getTeamMembership: () => Promise.resolve(member ? ({ role: 'MEMBER' } as never) : null),
})
useAgentDb({
  getConversationBySessionId: () => Promise.resolve(conversation as never),
  credentialSource: (c: unknown) => Promise.resolve(c as never),
})

const claims = (extra: Record<string, unknown> = {}) => ({
  aud: 'nuphos-preview-mcp',
  sub: 'alice',
  own: 'alice',
  sid: 'session-1',
  tid: 'team-1',
  ori: 'test',
  exp: Math.floor(Date.now() / 1000) + 300,
  iat: Math.floor(Date.now() / 1000),
  ...extra,
})
const bearer = (extra?: Record<string, unknown>) => `Bearer ${signClaims(claims(extra))}`

function reset() {
  revoked = false
  member = true
  conversation = { userId: 'alice', teamId: 'team-1', sessionId: 'bot-1' }
}

test('condition 1: only a valid, unrevoked, unlimited conversation token gets through', async () => {
  reset()
  const resolved = await resolveCatalogBot(bearer())

  expect(resolved).toMatchObject({ teamId: 'team-1', ownerUserId: 'alice', botId: 'bot-1' })
  expect(await resolved.stillAllowed()).toBe(true)
  for (const header of ['', 'Bearer nope', bearer({ exp: 1 }), bearer({ lim: { x: [] } })]) {
    await expect(resolveCatalogBot(header)).rejects.toMatchObject({ status: 403 })
  }
  revoked = true
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
})

test('condition 4: only the owner, in a conversation of the team, while still a member', async () => {
  reset()
  await expect(resolveCatalogBot(bearer({ sub: 'bob', hum: true }))).rejects.toMatchObject({
    code: 'personal_credential_owner_only',
  })
  conversation = { userId: 'bob', teamId: 'team-1', sessionId: 'bot-1' }
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
  conversation = { userId: 'alice', teamId: 'team-2', sessionId: 'bot-1' }
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
  reset()
  member = false
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
})

test('a token revoked or a membership lost after the check is seen again before the call', async () => {
  reset()
  const resolved = await resolveCatalogBot(bearer())

  freshChecks = []
  revoked = true
  expect(await resolved.stillAllowed()).toBe(false)
  expect(freshChecks).toEqual([true])
  reset()
  member = false
  expect(await resolved.stillAllowed()).toBe(false)
})

test('effects come from Composio hints; none or contradictory hints leave the action unclassified', () => {
  expect(classifyTool(['readOnlyHint'])).toEqual(['read'])
  expect(classifyTool(['createHint', 'updateHint'])).toEqual(['create', 'edit'])
  expect(classifyTool(['destructiveHint', 'idempotentHint'])).toEqual(['delete'])
  expect(classifyTool(['readOnlyHint', 'destructiveHint'])).toBeNull()
  expect(classifyTool(['important'])).toBeNull()
  expect(classifyTool(undefined)).toBeNull()
})

test('a catalog connection is a stable policy reference of its own source', () => {
  const key = catalogConnectionKey('0123456789abcdef01234567')

  expect(key).toBe('composio:0123456789abcdef01234567')
  expect(connectionRef.parse(key)).toEqual({
    key,
    source: 'composio',
    id: '0123456789abcdef01234567',
  })
  expect(connectionRef.safeParse('composio:notion').success).toBe(false)
})
