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
}
const specialist = { ...ctx, bergaRole: 'specialist' as const, ownerRequestId: 'message' }
const grant = {
  turn: 'turn',
  runtime,
  channels: [],
  workspaceStamp: 'selection-revision:turn-nonce',
}
const scope = { ...ctx, ...grant, folder: 'ce70af35-0880-43df-bf7f-49fa8aa411ff' }
const revision = 'selection-revision'
const nonce = 'turn-nonce'

test('screen access never exposes general Cua, credential, posting, resource or shell routes', () => {
  const previous = config.agent.engineScreenTest

  try {
    config.agent.engineScreenTest = false
    expect(() => workspaceOffer(scope, 5)).toThrow()
    config.agent.engineScreenTest = true
    const workspace = workspaceOffer(scope, 5)
    const access = { ...grant, workspace, workspaceStamp: `${revision}:${nonce}` }

    expect(workspace.tools).toEqual(['local_cua'])
    expect(workspace.hash).not.toBe(workspaceOffer(scope, 1).hash)
    expect(engineChat(specialist, access, 'engine_authorize').tools).toEqual({})
    for (const name of ['local_cua', 'engine_resource', 'get_credential', 'channel_post', 'bash'])
      expect(engineChat(ctx, access, name, new AbortController().signal).tools).toEqual({})
    expect(engineChat(ctx, access, 'engine_authorize').tools.engine_authorize).toBeFunction()
    config.agent.engineScreenTest = false
    expect(engineChat(ctx, access, 'engine_authorize').tools).toEqual({})
  } finally {
    config.agent.engineScreenTest = previous
  }
})

test('the isolated resource audience binds catalog, actor and revision and exposes no general tool', async () => {
  const { engineWorkspaceTest, engineTerminalTest, engineResourcesTest } = config.agent
  const signal = new AbortController().signal

  try {
    config.agent.engineWorkspaceTest = true
    config.agent.engineTerminalTest = true
    config.agent.engineResourcesTest = false
    const digest = 'e'.repeat(64)

    expect(() => workspaceOffer(scope, 4, digest)).toThrow()
    config.agent.engineResourcesTest = true
    expect(() => workspaceOffer(scope, 4)).toThrow()
    const workspace = workspaceOffer(scope, 4, digest)
    const engine = { ...grant, workspace, workspaceStamp: `${revision}:${nonce}` }
    const route = 'engine_resource'

    expect(workspace.hash).not.toBe(workspaceOffer(scope, 4, 'f'.repeat(64)).hash)
    expect(engineChat(specialist, engine, route, signal).tools).toEqual({})
    expect(engineChat(specialist, engine, 'engine_authorize', signal).tools).toEqual({})
    expect(engineChat(ctx, engine, route, signal).tools[route]).toBeFunction()
    expect(engineChat(ctx, engine, route).tools).toEqual({})
    expect(
      engineChat(
        ctx,
        { ...engine, workspace: { ...workspace, catalog: 'f'.repeat(64) } },
        route,
        signal,
      ).tools,
    ).toEqual({})
    for (const action of [
      'update_self',
      'bash',
      'get_credential',
      'channel_post',
      'read',
      'send_message_to_thread',
    ]) {
      expect(engineChat(ctx, engine, action, signal).tools).toEqual({})
    }
    for (const change of [
      { turnOrigin: 'trigger' as const },
      { turnKey: 'changed' },
      { conversationOwnerUserId: 'guest' },
    ])
      expect(engineChat({ ...ctx, ...change }, engine, route, signal).tools).toEqual({})
    const args = { runtimeId: runtime, hash: workspace.hash, action: 'list_resources' }
    const authorize = engineChat(ctx, engine, 'engine_authorize', signal).tools.engine_authorize!

    expect((await authorize(args)).isError).toBeTrue()
    conversations({
      getConversationBySessionId: async () => ({
        ...bot,
        mexericaEngineWorkspace: { ...bot.mexericaEngineWorkspace, version: 4 },
      }),
    })
    expect((await authorize(args)).structuredContent).toMatchObject({ authorized: true })
    expect((await authorize({ ...args, action: 'bash' })).isError).toBeTrue()
    const { resourceCatalog } = await import('./resource-access')
    const snapshot = await resourceCatalog(ctx, signal)
    const offered = workspaceOffer(scope, 4, snapshot.hash)
    const token = await mintPreviewMcpToken({
      ...ctx,
      engine: { ...engine, workspace: offered },
      apiOrigin: 'https://example.invalid',
    })
    const read = async (request: object) => {
      const response = await agentSessions.request(`/bot/teams/${ctx.teamId}/mcp-tools`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { name: route, arguments: { runtimeId: runtime, hash: offered.hash, request } },
        }),
      })

      return response.json()
    }

    expect(await read({ action: 'list_resources' })).toMatchObject({
      result: {
        structuredContent: {
          hash: offered.hash,
          action: 'list_resources',
          value: snapshot.catalog,
        },
      },
    })
    expect(await read({ action: 'list_resources', headers: {} })).toMatchObject({
      result: { isError: true },
    })
    expect(
      await read({ action: 'call_connector', id: digest, hash: digest, args: {} }),
    ).toMatchObject({ result: { isError: true } })
    config.agent.engineResourcesTest = false
    expect(await read({ action: 'list_resources' })).toMatchObject({ result: { isError: true } })
    expect((await authorize(args)).isError).toBeTrue()
    expect(engineChat(ctx, engine, route, signal).tools).toEqual({})
  } finally {
    conversations()
    Object.assign(config.agent, { engineWorkspaceTest, engineTerminalTest, engineResourcesTest })
  }
})

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useTokenRevocation({ isTokenRevoked: async () => false, waitPastSessionCutoffs: async () => {} })
useAgentsIdentity({ verifyAgentForActor: async () => ctx })
useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: ctx.teamId } }) })
const resolve = usePreviewToolContextResolve({ resolvePreviewToolContext: async () => ctx })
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

  expect(Object.keys(engineChat(specialist, current, check).tools)).toEqual([check])
  expect(engineChat(specialist, grant, check)).toEqual(denied)
  expect(engineChat(specialist, current, 'channel_read')).toEqual(denied)
  expect(engineChat(specialist, current)).toEqual(denied)
  expect(engineChat(specialist, { ...current, workspaceStamp: undefined }, check)).toEqual(denied)
  expect(engineChat(specialist, { ...current, channels: ['other'] }, check)).toEqual(denied)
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
    expect(engineChat({ ...specialist, ...change }, current, check)).toEqual(denied)
  config.agent.engineWorkspaceTest = false
  expect(engineChat(specialist, current, check)).toEqual(denied)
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
    expect(engineChat(specialist, access, action).tools).toEqual({})
  expect(engineChat(specialist, access, 'engine_authorize').tools.engine_authorize).toBeFunction()
  for (const bad of [
    { ...workspace, hash: '0'.repeat(64) },
    { ...workspace, tools: ['bash'] },
  ])
    expect(engineChat(specialist, { ...grant, workspace: bad }, 'engine_authorize').tools).toEqual(
      {},
    )
  expect(engineChat({ ...specialist, userId: 'guest' }, access, 'engine_authorize').tools).toEqual(
    {},
  )
  expect(engineChat({ ...specialist, turnKey: 'old' }, access, 'engine_authorize').tools).toEqual(
    {},
  )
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
  expect(engineChat(specialist, access, 'engine_authorize').tools.engine_authorize).toBeFunction()
  for (const action of [
    'edit',
    'write',
    'bash',
    'local_exec',
    'channel_post',
    'plugin_destinations',
  ])
    expect(engineChat(specialist, access, action).tools).toEqual({})
  const changed = { ...access, workspace: { ...workspace, version: 1 as const } }

  expect(engineChat(specialist, changed, 'engine_authorize').tools).toEqual({})
})

test('the signed workspace grant authorizes exactly the active read, never an outbound tool', async () => {
  const workspace = workspaceOffer(scope)
  const engine = { ...grant, workspace, workspaceStamp: `${revision}:${nonce}` }
  const access = await previewSessionAccess(
    specialist.sessionId,
    specialist.teamId,
    userId,
    userId,
    {
      engine,
      agentRuntime: specialist.agentRuntime,
      backendUrl: 'https://example.invalid',
    },
  )

  expect(access.mcpServers).toEqual([])
  expect(access.runtimeEnv?.MEXERICA_WORKSPACE_OFFER).toBe(JSON.stringify(workspace))
  const token = await mintPreviewMcpToken({
    ...specialist,
    engine,
    apiOrigin: 'https://example.invalid',
  })
  const path = `/bot/teams/${specialist.teamId}/mcp-tools`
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
    resolve({ resolvePreviewToolContext: async () => specialist })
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
      ...specialist,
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
    resolve()
    config.agent.engineWorkspaceTest = initialFlag
  }
})
