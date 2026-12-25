import { expect, test } from 'bun:test'

import { config } from '@/config'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { toolResult } from '@/lib/mcp/protocol'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePreviewToolContextResolve } from '@/lib/test/doubles/preview-tool-context-resolve'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { agentSessions } from '@/routes/agent-sessions'

import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'

useReservedBoundary(noReservedBots)

useEnabledEngine()

const owner = '64b000000000000000000001'
const teamId = '64b000000000000000000002'
const actor = '64b000000000000000000003'
const sessionId = 'bot'
const runtimeId = `local_${owner}_server_mexerica-engine_engine-98a40bb1-94de-49e9-86e7-9c2fdf345301`
const grant = { runtime: runtimeId, turn: 'now', channels: [] }
const bot = {
  userId: owner,
  teamId,
  sessionId,
  avatar: 'bot',
  runtimeId,
  agentRuntime: ENGINE,
  claudeCodePreviewContext: { activeTurnKey: grant.turn },
}
const claims = {
  teamId,
  sessionId,
  userId: actor,
  conversationOwnerUserId: owner,
  apiOrigin: 'https://test.invalid',
}
const context = { ...claims, agentRuntime: ENGINE, turnKey: grant.turn, locale: 'en' }

useRedis({ redisEnabled: () => false, withRedis: async () => null })
const revocation = useTokenRevocation({ isTokenRevoked: async () => false })
const identity = useAgentsIdentity({
  verifyAgentForActor: async (who, whose, id) =>
    who === actor && whose === owner && id === sessionId ? claims : null,
})
const membership = useIdentity({
  getTeamMembership: async () => ({ role: 'EDITOR', team: { id: teamId } }),
})
const conversations = useAgentDb({ getConversationBySessionId: async () => bot })
const resolve = usePreviewToolContextResolve({ resolvePreviewToolContext: async () => context })

async function request(token: string, args: object = { runtimeId }, method = 'tools/call') {
  return agentSessions.request(`/${sessionId}/teams/${teamId}/mcp-tools`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: { name: 'engine_authorize', arguments: args },
    }),
  })
}

async function denied(token: string, args?: object) {
  const response = await request(token, args)

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ result: { isError: true } })
}

test('the private host checks a delegated turn without adding a model action', async () => {
  const token = await mintPreviewMcpToken({ ...claims, engine: grant })

  expect(await (await request(token)).json()).toEqual({
    jsonrpc: '2.0',
    id: 1,
    result: toolResult({ authorized: true }),
  })
  expect(await (await request(token, {}, 'tools/list')).json()).toMatchObject({
    result: { tools: [] },
  })
  await denied(await mintPreviewMcpToken(claims))
  await denied(token, { runtimeId: runtimeId.replace('server', 'other') })
  await denied(token, { runtimeId, model: 'other' })
  await denied(token, {})
  await denied(await mintPreviewMcpToken({ ...claims, engine: { ...grant, turn: 'previous' } }))
})

test('the same grant is checked against the live bot, owner and turn on every use', async () => {
  const token = await mintPreviewMcpToken({ ...claims, engine: grant })

  for (const change of [
    { runtimeId: 'other' },
    { sessionId: 'other' },
    { teamId: 'other' },
    { userId: actor },
    { agentRuntime: 'opencode' },
    { archivedAt: new Date() },
    { workspace: 'folder' },
    { avatar: null },
    { claudeCodePreviewContext: { activeTurnKey: 'next' } },
    { claudeCodePreviewContext: {} },
  ]) {
    conversations({ getConversationBySessionId: async () => ({ ...bot, ...change }) })
    await denied(token)
  }
  conversations()
  membership({
    getTeamMembership: async (who) =>
      who === actor ? { role: 'EDITOR', team: { id: teamId } } : null,
  })
  await denied(token)
  membership()
  resolve({ resolvePreviewToolContext: async () => ({ ...context, bergaRole: 'leader' }) })
  await denied(token)
})

test('a grant issued before shutdown cannot authorize a new host event', async () => {
  const token = await mintPreviewMcpToken({ ...claims, engine: grant })

  config.mexericaEngineEnabled = false
  membership({ authenticateToken: () => Promise.resolve(null) })
  expect((await request(token)).status).toBe(401)
})

test('revocation and loss of actor access interrupt further host checks', async () => {
  const token = await mintPreviewMcpToken({ ...claims, engine: grant })

  identity({ verifyAgentForActor: async () => null })
  expect((await request(token)).status).toBe(403)
  identity()
  revocation({ isTokenRevoked: async () => true })
  expect((await request(token)).status).toBe(401)
})
