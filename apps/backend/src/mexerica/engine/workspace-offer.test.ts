import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import {
  mintPreviewMcpToken,
  signClaims,
  signedPayload,
  verifyPreviewMcpToken,
} from '@/lib/claude-code-preview/mcp-token'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLocalRuntimeCatalog } from '@/lib/test/doubles/local-runtime-catalog'
import { usePreviewToolContextResolve } from '@/lib/test/doubles/preview-tool-context-resolve'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agentSessions } from '@/routes/agent-sessions'

import { useEnabledEngine } from './test-enabled'
import { engineChat } from './chat'
import { workspaceOffer, workspacePrompt } from './workspace-offer'

useEnabledEngine()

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
  bergaRole: 'specialist' as const,
  ownerRequestId: 'message',
}
const grant = {
  turn: 'turn',
  runtime,
  channels: [],
  workspaceStamp: 'selection-revision:turn-nonce',
}
const scope = { ...ctx, ...grant, folder: 'ce70af35-0880-43df-bf7f-49fa8aa411ff' }
const revision = 'selection-revision'
const nonce = 'turn-nonce'

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useTokenRevocation({ isTokenRevoked: async () => false, waitPastSessionCutoffs: async () => {} })
useAgentsIdentity({ verifyAgentForActor: async () => ctx })
useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: ctx.teamId } }) })
usePreviewToolContextResolve({ resolvePreviewToolContext: async () => ctx })
const bot = {
  ...ctx,
  avatar: 'bot',
  generalAccess: 'none',
  runtimeId: runtime,
  claudeCodePreviewContext: {
    activeTurnKey: grant.turn,
    activeTurnOrigin: 'user',
    ownerRequestId: 'message',
    engineWorkspaceNonce: nonce,
  },
  mexericaEngineWorkspace: { runtimeId: runtime, folder: scope.folder, version: 1, revision },
}
const conversations = useAgentDb({ getConversationBySessionId: async () => bot })

useAutoModeStore({ getSessionBypass: async () => false })
useAgentDeviceStore({
  getAgentDevice: async () => ({
    userId,
    deviceId: 'desktop',
    label: 'Desktop',
    platform: 'linux',
    allowLocalExec: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
})
const catalog = useLocalRuntimeCatalog({
  listOwnLocalRuntimes: async () => [
    {
      id: runtime,
      provider: ctx.agentRuntime,
      label: 'Desktop',
      status: 'active',
      kind: 'local',
      createdAt: '',
      local: {
        deviceId: 'desktop',
        deviceLabel: 'Desktop',
        ownerUserId: userId,
        instanceId: 'engine-11111111-1111-1111-1111-111111111111',
        online: true,
        signedIn: true,
        engine: { origin: 'embedded', model: 'model', kind: 'card', version: '1.8.0' },
      },
    },
  ],
})

const originalWorkspace = config.agent.engineWorkspaceTest

beforeEach(() => {
  config.agent.engineWorkspaceTest = true
})
afterEach(() => {
  config.agent.engineWorkspaceTest = originalWorkspace
})

test('the private checkpoint exists only for the specialist with a signed owner workspace', () => {
  const current = { ...grant, workspace: workspaceOffer(scope) }
  const check = 'engine_authorize'
  const denied = { surface: expect.objectContaining({ toolDefinitions: [] }), tools: {} }

  expect(Object.keys(engineChat(ctx, current, check).tools)).toEqual([check])
  expect(engineChat(ctx, grant, check)).toEqual(denied)
  expect(engineChat(ctx, current, 'channel_read')).toEqual(denied)
  expect(engineChat(ctx, current)).toEqual(denied)
  expect(engineChat(ctx, { ...current, workspaceStamp: undefined }, check)).toEqual(denied)
  expect(engineChat(ctx, { ...current, channels: ['other'] }, check)).toEqual(denied)
  for (const change of [
    { bergaRole: 'leader' as const },
    { bergaRole: undefined },
    { ownerRequestId: undefined },
    { userId: 'guest' },
    { conversationOwnerUserId: 'other' },
    { sessionId: 'other' },
    { teamId: 'other' },
    { turnOrigin: 'trigger' as const },
    { agentRuntime: 'opencode' },
    { slackThread: { teamId: 'team', channelId: 'channel', threadTs: 'thread' } },
  ])
    expect(engineChat({ ...ctx, ...change }, current, check)).toEqual(denied)
  config.agent.engineWorkspaceTest = false
  expect(engineChat(ctx, current, check)).toEqual(denied)
})

test('an absent or mismatched device cannot mint an offer', () => {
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
  const engine = { ...grant, workspace, workspaceStamp: `${revision}:${nonce}` }
  const access = await previewSessionAccess(ctx.sessionId, ctx.teamId, userId, userId, {
    engine,
    agentRuntime: ctx.agentRuntime,
    backendUrl: 'https://example.invalid',
  })

  expect(access.mcpServers).toEqual([])
  expect(access.runtimeEnv?.MEXERICA_WORKSPACE_OFFER).toBe(JSON.stringify(workspace))
  const token = await mintPreviewMcpToken({ ...ctx, engine, apiOrigin: 'https://example.invalid' })
  const path = `/bot/teams/${ctx.teamId}/mcp-tools`
  const check = async (name: string, args: object, bearer = token) => {
    const response = await agentSessions.request(path, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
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

  const initialFlag = config.agent.engineWorkspaceTest

  try {
    config.agent.engineWorkspaceTest = false
    expect(await check('engine_authorize', args)).toMatchObject(denied)
    config.agent.engineWorkspaceTest = true
    expect(await check('engine_authorize', args)).toMatchObject({
      result: { structuredContent: { authorized: true, hash: workspace.hash, action: 'read' } },
    })
    expect(await check('engine_authorize', { ...args, action: 'edit' })).toMatchObject(denied)
    expect(await check('engine_authorize', { runtimeId: runtime })).toMatchObject(denied)
    catalog({ listOwnLocalRuntimes: async () => [] })
    expect(await check('engine_authorize', args)).toMatchObject(denied)
    catalog()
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
    for (const change of [
      { public: true },
      { external: true },
      { generalAccess: 'view' },
      { participantIds: ['guest'] },
      { parentSessionId: 'other' },
      { claudeCodePreviewContext: { ...bot.claudeCodePreviewContext, ownerRequestId: 'other' } },
      { archivedAt: new Date() },
      { mexericaEngineWorkspace: undefined },
      { mexericaEngineWorkspace: { ...bot.mexericaEngineWorkspace, revision: 'new' } },
      { mexericaEngineWorkspace: { ...bot.mexericaEngineWorkspace, version: 2 } },
      {
        claudeCodePreviewContext: {
          ...bot.claudeCodePreviewContext,
          engineWorkspaceNonce: 'other-turn',
        },
      },
    ]) {
      conversations({ getConversationBySessionId: async () => ({ ...bot, ...change }) })
      expect(await check('engine_authorize', args)).toMatchObject(denied)
    }
    const v2 = workspaceOffer(scope, 2)
    const editing = await mintPreviewMcpToken({
      ...ctx,
      engine: { ...engine, workspace: v2 },
      apiOrigin: 'https://example.invalid',
    })
    const claims = signedPayload(editing)

    expect(claims?.aud).toBe('mexerica-engine-workspace')
    expect(
      verifyPreviewMcpToken(signClaims({ ...claims, aud: 'mexerica-engine' }), path),
    ).toBeNull()
    conversations({
      getConversationBySessionId: async () => ({
        ...bot,
        mexericaEngineWorkspace: { ...bot.mexericaEngineWorkspace, version: 2 },
      }),
    })
    expect(await check('engine_authorize', { runtimeId: runtime }, editing)).toMatchObject(denied)
    expect(
      await check('engine_authorize', { ...args, hash: v2.hash, action: 'edit' }, editing),
    ).toMatchObject({
      result: { structuredContent: { authorized: true, hash: v2.hash, action: 'edit' } },
    })
    config.agent.engineWorkspaceTest = false
    conversations()
    expect(await check('engine_authorize', args)).toMatchObject(denied)
  } finally {
    conversations()
    catalog()
    config.agent.engineWorkspaceTest = initialFlag
  }
})
