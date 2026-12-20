import { expect, test } from 'bun:test'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'

import { createRuntimeCatalog } from './runtime-catalog'

import type { CatalogTarget } from './handoff'

const actor = { userId: 'fixture-actor', sessionId: 'fixture-session' }
const teamId = 'fixture-team'
const path = `/agent-sessions/${actor.sessionId}/teams/${teamId}/mcp-servers/catalog`
const target: CatalogTarget = {
  server: 'Library',
  tool: 'lookup',
  args: ['query'],
  description: 'Find books',
  serverId: 'fixture-server',
  connectionRevision: 'connection-v1',
  toolVersion: 'tool-v1',
}
let revoked = false

useTokenRevocation({
  isTokenRevoked: () => Promise.resolve(revoked),
  inheritRevocation: () => Promise.resolve(false),
})

const mint = () =>
  mintPreviewMcpToken({
    userId: actor.userId,
    sessionId: actor.sessionId,
    teamId,
    apiOrigin: 'https://backend.example',
    humanTurn: true,
  })

test('a signed runtime has only its own live catalog and revocation takes effect during TTL', async () => {
  const registry = createRuntimeCatalog()
  const token = await mint()
  const newer = await mint()
  let enabled = true
  let revision = target.connectionRevision
  const prepared = registry.prepare(token, path, {
    turnId: 'fixture-turn',
    live: () => Promise.resolve(enabled),
    revisions: () => Promise.resolve(new Map([[target.serverId, revision]])),
    dispatch: () => {
      throw new Error('must not send while listing')
    },
  })
  const open = (bearer: string, userId = actor.userId, team = teamId) =>
    registry.open({
      path,
      agent: { ...actor, userId },
      teamId: team,
      authorization: `Bearer ${bearer}`,
      signal: new AbortController().signal,
    })

  expect(await open(token)).toBeUndefined()
  expect(
    prepared?.register([
      {
        id: target.serverId,
        revision: target.connectionRevision,
        tools: [target],
        bytes: 40_000,
        catalogable: true,
        eager: { name: 'Library', type: 'http', url: 'https://backend.example/mcp', headers: [] },
      },
    ]),
  ).toBe(true)
  expect(await open(newer)).toBeUndefined()
  expect(await open(token, 'fixture-other')).toBeUndefined()
  expect(await open(token, actor.userId, 'fixture-other')).toBeUndefined()
  const bridge = await open(token)

  expect(await bridge?.read()).toEqual([target])
  revision = 'connection-v2'
  expect(await bridge?.read()).toEqual([])
  revision = target.connectionRevision
  revoked = true
  try {
    expect(await bridge?.read()).toEqual([])
    expect(await open(token)).toBeUndefined()
  } finally {
    revoked = false
  }
  enabled = false
  expect(await open(token)).toBeUndefined()
})
