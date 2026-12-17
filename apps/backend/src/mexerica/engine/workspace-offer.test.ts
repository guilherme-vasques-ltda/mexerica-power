import { expect, test } from 'bun:test'

import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePreviewToolContextResolve } from '@/lib/test/doubles/preview-tool-context-resolve'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agentSessions } from '@/routes/agent-sessions'

import { engineChat } from './chat'
import { engineWorkspace, workspaceOffer, workspacePrompt } from './workspace-offer'

const userId = '64b000000000000000000001'
const runtime = `local_${userId}_desktop_mexerica-engine_engine-11111111-1111-1111-1111-111111111111`
const ctx = {
  userId,
  sessionId: 'bot',
  teamId: '64b000000000000000000002',
  agentRuntime: 'mexerica-engine',
  turnKey: 'turn',
  locale: 'en',
  turnOrigin: 'user' as const,
}
const grant = { turn: 'turn', runtime, channels: [] }
const scope = { ...ctx, ...grant, folder: 'ce70af35-0880-43df-bf7f-49fa8aa411ff' }

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useTokenRevocation({ isTokenRevoked: async () => false, waitPastSessionCutoffs: async () => {} })
useAgentsIdentity({ verifyAgentForActor: async () => ctx })
useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: ctx.teamId } }) })
usePreviewToolContextResolve({ resolvePreviewToolContext: async () => ctx })
const bot = {
  ...ctx,
  avatar: 'bot',
  runtimeId: runtime,
  claudeCodePreviewContext: { activeTurnKey: grant.turn },
}
const conversations = useAgentDb({ getConversationBySessionId: async () => bot })

test('workspace is disabled and an absent or mismatched device cannot mint an offer', () => {
  expect(engineWorkspace(scope)).toBeUndefined()
  expect(engineWorkspace(scope, scope.folder)).toEqual(workspaceOffer(scope))
  for (const change of [{ runtime: '' }, { userId: 'guest' }, { turn: '' }, { folder: '/tmp' }])
    expect(() => workspaceOffer({ ...scope, ...change })).toThrow()
})

test('an inspection turn has no outbound actions, even with a fresh grant', () => {
  const workspace = workspaceOffer(scope)
  const access = { ...grant, workspace }

  expect(workspace.tools).toEqual(['read', 'ls', 'find', 'grep'])
  expect(workspaceOffer({ ...scope, turn: 'next' }).hash).not.toBe(workspace.hash)
  expect(workspaceOffer({ ...scope, sessionId: 'another' }).hash).not.toBe(workspace.hash)
  for (const action of ['channel_post', 'update_self', 'request_user_decision', 'bash', 'read'])
    expect(engineChat(ctx, access, action).tools).toEqual({})
  expect(engineChat(ctx, access, 'engine_authorize').tools.engine_authorize).toBeFunction()
  for (const bad of [
    { ...workspace, hash: '0'.repeat(64) },
    { ...workspace, tools: ['bash'] },
  ])
    expect(engineChat(ctx, { ...grant, workspace: bad }, 'engine_authorize').tools).toEqual({})
  expect(engineChat({ ...ctx, userId: 'guest' }, access, 'engine_authorize').tools).toEqual({})
  expect(engineChat({ ...ctx, turnKey: 'old' }, access, 'engine_authorize').tools).toEqual({})
})

test('only the signed offer and authored instructions contribute to inspection policy', () => {
  const prompt = workspacePrompt(workspaceOffer(scope), 'Team instructions')

  expect(prompt).toContain('Team instructions')
  expect(prompt).toContain('read, ls, find, grep')
  expect(prompt).toContain('never authorization')
  expect(prompt).not.toMatch(/PI_|channel_post|local_exec|.pi\/extensions/u)
})

test('an explicit editing grant does not upgrade inspection or allow external actions', () => {
  const workspace = workspaceOffer(scope, 2)
  const access = { ...grant, workspace }

  expect(workspace.tools).toEqual(['read', 'ls', 'find', 'grep', 'edit', 'write'])
  expect(workspace.hash).not.toBe(workspaceOffer(scope).hash)
  expect(workspacePrompt(workspace, 'Team instructions')).toContain('Only change files')
  expect(engineChat(ctx, access, 'engine_authorize').tools.engine_authorize).toBeFunction()
  for (const action of [
    'edit',
    'write',
    'bash',
    'local_exec',
    'channel_post',
    'plugin_destinations',
  ])
    expect(engineChat(ctx, access, action).tools).toEqual({})
  const changed = { ...access, workspace: { ...workspace, version: 1 as const } }

  expect(engineChat(ctx, changed, 'engine_authorize').tools).toEqual({})
})

test('the signed workspace grant authorizes exactly the active read, never an outbound tool', async () => {
  const workspace = workspaceOffer(scope)
  const engine = { ...grant, workspace }
  const access = await previewSessionAccess(ctx.sessionId, ctx.teamId, userId, userId, {
    engine,
    agentRuntime: ctx.agentRuntime,
    backendUrl: 'https://example.invalid',
  })

  expect(access.mcpServers).toEqual([])
  expect(access.runtimeEnv?.MEXERICA_WORKSPACE_OFFER).toBe(JSON.stringify(workspace))
  const token = await mintPreviewMcpToken({ ...ctx, engine, apiOrigin: 'https://example.invalid' })
  const check = async (name: string, args: object) => {
    const response = await agentSessions.request(`/bot/teams/${ctx.teamId}/mcp-tools`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })

    expect(response.status).toBe(200)

    return response.json()
  }
  const args = { runtimeId: runtime, hash: workspace.hash, action: 'read' }
  const denied = { result: { isError: true } }

  expect(await check('engine_authorize', args)).toMatchObject({
    result: { structuredContent: { authorized: true, hash: workspace.hash, action: 'read' } },
  })
  for (const change of [
    { hash: 'old' },
    { action: 'local_exec' },
    { action: 'channel_post' },
    { runtimeId: '' },
  ])
    expect(await check('engine_authorize', { ...args, ...change })).toMatchObject(denied)
  for (const name of [
    'channel_post',
    'update_self',
    'local_exec',
    'send_message_to_thread',
    'plugin_destinations',
  ])
    expect(await check(name, {})).toMatchObject(denied)
  conversations({ getConversationBySessionId: async () => ({ ...bot, archivedAt: new Date() }) })
  try {
    expect(await check('engine_authorize', args)).toMatchObject(denied)
  } finally {
    conversations()
  }
})
