import { beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { promptMeta, sessionMeta } from '@/lib/claude-code-preview/openab-acp-session'
import { buildPreviewSystemPrompt } from '@/lib/claude-code-preview/preview-prompt'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useDb } from '@/lib/test/doubles/db'
import { useDbChannels } from '@/lib/test/doubles/db-channels'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePreviewToolContextResolve } from '@/lib/test/doubles/preview-tool-context-resolve'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agentCorePrompt } from '@/mexerica/agent-prompt'
import { topicRelayId } from '@/mexerica/bot-topics/relay-types'
import { agentSessions } from '@/routes/agent-sessions'

import { verifyMexericaAiTurnToken, withMexericaAiTurn } from '../ai-gateway-turn'

import { chatTools, engineChat } from './chat'
import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'

import type { ToolHandler } from '@/lib/mcp/protocol'
import type { ChatGrant } from './actions'

const userId = '64b000000000000000000001'
const teamId = '64b000000000000000000002'
const channelId = '006adc12-b4ab-4bd0-8a8c-c72bdcdf7f27'
const sessionId = 'bot'
const path = '/bot/teams/' + teamId + '/mcp-tools'
const grant = { turn: 'turn', runtime: 'host', channels: [channelId] }
const context = {
  sessionId,
  teamId,
  userId,
  turnKey: grant.turn,
  locale: 'en',
  agentRuntime: ENGINE,
  turnOrigin: 'trigger' as const,
}
const bot = {
  sessionId,
  teamId,
  userId,
  avatar: 'bot',
  agentRuntime: ENGINE,
  runtimeId: grant.runtime,
  claudeCodePreviewContext: { activeTurnKey: grant.turn },
}
const channel = {
  sessionId: channelId,
  teamId,
  userId,
  kind: 'channel',
  agentSessionIds: [sessionId],
}
const updates: unknown[] = []
const question = { title: 'Choose a color', body: 'For the title', options: ['Red', 'Blue'] }

useTokenRevocation({ isTokenRevoked: async () => false, waitPastSessionCutoffs: async () => {} })
useAgentsIdentity({ verifyAgentForActor: async () => ({ sessionId, userId }) })
useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: teamId } }) })
useRedis({ redisEnabled: () => false, withRedis: async () => null })
usePreviewToolContextResolve({ resolvePreviewToolContext: async () => context })
const conversations = useAgentDb({
  getConversationBySessionId: async (id) => (id === sessionId ? bot : channel),
})

useDbChannels({ readChannelMessages: async () => ({ messages: [{ text: 'hello', index: 0 }] }) })
useDb({
  db: () => ({
    collection: () => ({
      find: () => ({ limit: () => ({ toArray: async () => [] }), toArray: async () => [] }),
      findOne: async () => null,
      countDocuments: async (filter: Record<string, unknown>) =>
        filter.sessionId === sessionId &&
        filter.userId === userId &&
        filter['claudeCodePreviewContext.activeTurnKey'] === grant.turn &&
        filter['claudeCodePreviewContext.mexericaAiNonce'] === 'execution'
          ? 1
          : 0,
      updateOne: async (_query: unknown, update: unknown) => {
        updates.push(update)

        return { matchedCount: 1 }
      },
    }),
  }),
})

useEnabledEngine()

const corePromptDefault = config.mexericaAgentCorePrompt

beforeEach(() => {
  updates.length = 0
  config.mexericaAgentCorePrompt = corePromptDefault
})

async function call(token: string, name: string, args: object) {
  const response = await agentSessions.request(path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })

  expect(response.status).toBe(200)

  return response.json()
}

test('disabling the engine invalidates issued grants and refuses a renewal', async () => {
  const args = { userId, sessionId, teamId, apiOrigin: 'https://test.invalid', engine: grant }
  const token = await mintPreviewMcpToken(args)

  expect(verifyPreviewMcpToken(token, path)?.engine).toEqual(grant)
  config.mexericaEngineEnabled = false
  expect(verifyPreviewMcpToken(token, path)).toBeNull()
  await expect(mintPreviewMcpToken(args)).rejects.toThrow()
  expect(engineChat(context, grant, 'engine_authorize').tools).toEqual({})
  expect(engineChat(context, grant).tools).toEqual({})
})

test('initial and renewed credentials only grant this turn on the tools endpoint', async () => {
  for (const includeCustomMcp of [true, false]) {
    const access = await previewSessionAccess(sessionId, teamId, userId, userId, {
      backendUrl: 'https://test.invalid',
      engine: grant,
      includeCustomMcp,
      agentRuntime: ENGINE,
    })
    const token = access.runtimeEnv?.NUPHOS_TOKEN ?? ''

    expect(access.mcpServers).toEqual([])
    expect(Object.keys(access.runtimeEnv ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
      'NUPHOS_SESSION_ID',
      'NUPHOS_TEAM_ID',
      'NUPHOS_TOKEN',
    ])
    expect(verifyMexericaAiTurnToken(token)).toBeNull()
    expect(verifyPreviewMcpToken(token, '/agent-sessions' + path)?.engine).toEqual(grant)
    for (const other of [
      undefined,
      path.replace('bot/', 'other/'),
      path.replace(teamId, 'other'),
      path.replace('mcp-tools', 'mcp'),
      path.replace('mcp-tools', 'selected-credentials'),
    ]) {
      expect(verifyPreviewMcpToken(token, other)).toBeNull()
    }
    expect(await call(token, 'channel_read', { channelId })).toMatchObject({
      result: { structuredContent: { messages: [{ index: 0, text: 'hello' }] } },
    })
    expect(await call(token, 'local_exec', {})).toMatchObject({ result: { isError: true } })
    expect(await call(token, 'plugin_destinations', { label: 'List actions' })).toMatchObject({
      result: { isError: true },
    })
  }
})

test('an ordinary conversation credential cannot use the engine chat actions', async () => {
  const token = await mintPreviewMcpToken({
    userId,
    sessionId,
    teamId,
    apiOrigin: 'https://test.invalid',
  })

  expect(await call(token, 'channel_read', { channelId })).toMatchObject({
    result: { isError: true },
  })
})

test('private topic scope is bound to the owner, turn and exact tools endpoint', async () => {
  const args = {
    userId,
    sessionId,
    teamId,
    apiOrigin: 'https://test.invalid',
    turnKey: grant.turn,
    turnOrigin: 'user' as const,
  }
  const engine = {
    ...grant,
    channels: [],
    botTopicRelay: { version: 1, scope: 'answer' },
    botTopicQuestionIds: [topicRelayId('outbound', 'fixture')],
  } satisfies ChatGrant
  const token = await mintPreviewMcpToken({ ...args, engine })

  expect(verifyPreviewMcpToken(token, path)?.engine).toEqual(engine)
  expect(verifyPreviewMcpToken(token, path.replace('mcp-tools', 'mcp'))).toBeNull()
  expect(verifyPreviewMcpToken(token, path.replace('bot/', 'other/'))).toBeNull()
  for (const input of [
    { ...args, turnKey: 'another-turn', engine },
    { ...args, conversationOwnerUserId: 'another-actor', engine },
    { ...args, engine: { ...engine, botTopicQuestionIds: [] } },
    { ...args, engine: { ...engine, botTopicRelay: undefined } },
    { ...args, engine: { ...engine, botTopicRelay: { ...engine.botTopicRelay, version: 2 } } },
  ]) {
    const legacy = input as Parameters<typeof mintPreviewMcpToken>[0]

    expect(verifyPreviewMcpToken(await mintPreviewMcpToken(legacy), path)).toBeNull()
  }
})

test('the engine grant always limits the session to chat actions regardless of plugin access', async () => {
  for (const blockCodingPlugins of [true, false]) {
    const { tools } = await chatTools(
      { ...context, blockCodingPlugins },
      { method: 'tools/call', params: { name: 'plugin_destinations' } },
      grant,
    )

    expect(Object.keys(tools).sort((a, b) => a.localeCompare(b))).toEqual([
      'channel_post',
      'channel_read',
      'request_user_decision',
      'update_self',
    ])
  }
})

test('stale grants and unrelated roles never receive handlers', () => {
  expect(engineChat(context, undefined).tools).toEqual({})
  expect(engineChat({ ...context, turnKey: 'next' }, grant).tools).toEqual({})
  expect(engineChat({ ...context, agentRuntime: 'pi' }, grant).tools).toEqual({})
  expect(engineChat({ ...context, bergaRole: 'leader' }, grant).tools).toEqual({})
})

test('a public search grants only posting to its private chat and the host claim', () => {
  const searchGrant = { ...grant, publicSearch: true as const }

  expect(Object.keys(engineChat(context, searchGrant).tools)).toEqual(['channel_post'])
  expect(Object.keys(engineChat(context, searchGrant, 'engine_public_search').tools)).toEqual([
    'engine_public_search',
  ])
  expect(engineChat(context, { ...grant, publicSearch: 'blocked' }).tools).toEqual({})
})

test('a capability request cannot add plan tools to a public search grant', () => {
  const call = 'engine_plan_capabilities'
  const request = { method: 'tools/call', params: { name: call, arguments: { versions: [1] } } }

  expect(Object.keys(engineChat(context, grant, call, true, request).tools)).toEqual([call])
  expect(
    Object.keys(engineChat(context, { ...grant, publicSearch: true }, call, true, request).tools),
  ).toEqual(['channel_post'])
  expect(engineChat(context, { ...grant, publicSearch: true }, 'engine_authorize').tools).toEqual(
    {},
  )
})

test('a topic or answer grant never exposes the plan handlers', async () => {
  for (const name of ['engine_plan_capabilities', 'plugin_propose']) {
    const payload = { method: 'tools/call', params: { name, arguments: { versions: [1] } } }

    expect(engineChat(context, grant, name, true, payload).tools).toHaveProperty(name)
    for (const scope of ['topic', 'answer'] as const) {
      const scoped = { ...grant, botTopicRelay: { version: 1 as const, scope } }

      expect(engineChat(context, scoped, name, true, payload).tools).not.toHaveProperty(name)
      expect((await chatTools(context, payload, scoped)).tools).not.toHaveProperty(name)
    }
  }
})

test('a live grant stops working after changing the bot, membership or turn', async () => {
  const tools: Record<string, ToolHandler> = engineChat(context, grant).tools

  for (const replacement of [
    { ...bot, userId: 'other' },
    { ...bot, archivedAt: new Date() },
    { ...bot, runtimeId: 'other' },
    { ...bot, agentRuntime: 'opencode' },
    { ...bot, claudeCodePreviewContext: { activeTurnKey: 'next' } },
  ]) {
    conversations({
      getConversationBySessionId: async (id) => (id === sessionId ? replacement : channel),
    })
    expect((await tools.channel_read!({ channelId })).isError).toBe(true)
  }
  conversations({
    getConversationBySessionId: async (id) =>
      id === sessionId ? bot : { ...channel, agentSessionIds: [] },
  })
  expect((await tools.channel_read!({ channelId })).isError).toBe(true)
})

test('group chats cannot request private decisions and triggers cannot change settings', async () => {
  const tools: Record<string, ToolHandler> = engineChat(context, grant).tools

  expect((await tools.update_self!({ instructions: 'Brief answers.' })).isError).toBe(true)
  conversations({
    getConversationBySessionId: async (id) =>
      id === sessionId ? bot : { ...channel, group: true },
  })
  expect((await tools.request_user_decision!(question)).isError).toBe(true)
  expect(updates).toEqual([])
})

test('the owner can receive one preference card with no automatic application', async () => {
  const tools: Record<string, ToolHandler> = engineChat(context, grant).tools

  expect((await tools.request_user_decision!(question)).structuredContent).toEqual({
    asked: true,
    applied: false,
  })
  expect(updates).toContainEqual(
    expect.objectContaining({
      $push: expect.objectContaining({
        inputRequests: expect.objectContaining({
          $each: [expect.objectContaining({ category: 'preference', question: question.title })],
        }),
      }),
    }),
  )
})

test('session and prompt carry separate chat and managed permissions only for a live execution', async () => {
  const turn = {
    sessionId,
    teamId,
    actorUserId: userId,
    ownerUserId: userId,
    turnKey: grant.turn,
    nonce: 'execution',
  }
  const access = await previewSessionAccess(sessionId, teamId, userId, userId, {
    backendUrl: 'https://test.invalid',
    engine: grant,
    agentRuntime: ENGINE,
  })
  const stale = await withMexericaAiTurn(access, { ...turn, nonce: 'stale' }, true, [])
  const managed = await withMexericaAiTurn(access, turn, true, [])
  const token = managed.runtimeEnv?.MEXERICA_AI_TOKEN ?? ''
  const runtime = {
    provider: ENGINE,
    env: managed.runtimeEnv,
    defaults: { model: 'selected' },
  } as const

  expect(stale.runtimeEnv).not.toHaveProperty('MEXERICA_AI_TOKEN')
  expect(verifyMexericaAiTurnToken(token)).toMatchObject({
    trn: grant.turn,
    sid: sessionId,
    tid: teamId,
  })
  expect(verifyPreviewMcpToken(token, path)).toBeNull()
  const session = sessionMeta(undefined, runtime)._meta as Record<string, unknown>

  expect(
    Object.keys(session['dev.openab/credentials'] as object).sort((a, b) => a.localeCompare(b)),
  ).toEqual(['MEXERICA_AI_TOKEN', 'NUPHOS_TOKEN'])
  expect(session).not.toHaveProperty('dev.openab/workingDir')
  expect(session['ai.nuphos/session']).toMatchObject({
    env: { NUPHOS_SESSION_ID: sessionId, NUPHOS_TEAM_ID: teamId },
  })
  expect(session['ai.nuphos/runtimeDefaults']).toEqual({ model: 'selected' })
  const prompt = promptMeta(true, { runtime, mcpServers: managed.mcpServers })._meta as Record<
    string,
    unknown
  >

  expect(prompt['dev.openab/mcpServers']).toEqual([])
  expect(prompt['dev.openab/sessionMeta']).toMatchObject(session)
})

test('restoring the engine without an active grant sends only conversation identifiers', async () => {
  const access = await previewSessionAccess(sessionId, teamId, userId, userId, {
    agentRuntime: ENGINE,
    backendUrl: 'https://test.invalid',
  })

  expect(access.mcpServers).toEqual([])
  expect(access.runtimeEnv).toEqual({ NUPHOS_TEAM_ID: teamId, NUPHOS_SESSION_ID: sessionId })
})

const emptyEnginePrompt = () =>
  buildPreviewSystemPrompt({
    provider: ENGINE,
    sessionId,
    teamId: 'without-stored-instructions',
    userId,
    locale: 'en',
  })

test('an empty instruction block leaves the embedded chat marker and, when on, the core', async () => {
  config.mexericaAgentCorePrompt = false
  expect(await emptyEnginePrompt()).toBe('[Mexerica chat v1]\n')
  config.mexericaAgentCorePrompt = true
  expect(await emptyEnginePrompt()).toBe(`[Mexerica chat v1]\n${agentCorePrompt()}`)
})

test.each(['topic', 'answer'] as const)(
  'the %s scope is prompt-only and omits legacy action guidance',
  async (scope) => {
    const relay = { version: 1, scope } as const
    const text = await buildPreviewSystemPrompt({
      provider: ENGINE,
      sessionId,
      teamId: 'without-stored-instructions',
      userId,
      locale: 'en',
      engineTopicRelay: relay,
    })
    const runtime = { provider: ENGINE } as const

    expect(text).toContain(scope === 'topic' ? 'send_bot_topic_note' : 'answer_bot_topic_question')
    for (const tool of ['channel_post', 'channel_read', 'update_self', 'plugin_propose'])
      expect(text).not.toContain(tool)
    expect(promptMeta(false, { runtime, mcpServers: [], engineTopicRelay: relay })).toMatchObject({
      _meta: { 'dev.openab/sessionMeta': { 'ai.mexerica/botTopicRelay': relay } },
    })
    expect(JSON.stringify(sessionMeta(text, runtime))).not.toContain('ai.mexerica/botTopicRelay')
    expect(
      JSON.stringify(
        promptMeta(false, {
          runtime: { provider: 'codex' },
          mcpServers: [],
          engineTopicRelay: relay,
        }),
      ),
    ).not.toContain('ai.mexerica/botTopicRelay')
  },
)
