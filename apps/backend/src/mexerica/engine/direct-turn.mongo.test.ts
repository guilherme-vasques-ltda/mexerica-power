import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { agentRuns } from '@/lib/agent/run-admission'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { agentSessions } from '@/routes/agent-sessions'

import { ENGINE } from './report'

import type { ChatGrant } from './actions'
import type { AgentConversation, ConversationPreviewContext } from '@/lib/agent/db/shared'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { AgentRun } from '@/routes/agent/types'

const userId = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sessionId = randomUUID()
const runtimeId = `local_${userId}_fixture_${ENGINE}_engine-${randomUUID()}`
const streamId = randomUUID()
const turn = randomUUID()
const ownerMessage = randomUUID()
const grant = { runtime: runtimeId, turn, channels: [] }
const preview: ConversationPreviewContext = {
  activeTurnKey: turn,
  activeTurnOrigin: 'user',
  activeTurnHuman: true,
  ownerRequestId: ownerMessage,
  notebookSource: { messageId: ownerMessage, streamId },
}
const bot: AgentConversation = {
  userId,
  teamId,
  sessionId,
  avatar: 'bot',
  title: 'Bot',
  firstMessage: '',
  createdAt: new Date(),
  lastActiveAt: new Date(),
  messageCount: 0,
  generalAccess: 'none',
  agentRuntime: ENGINE,
  runtimeId,
  claudeCodePreviewContext: preview,
}
const channelId = randomUUID()
const actions = {
  channel_read: { channelId },
  channel_post: { channelId, text: 'Hello' },
  request_user_decision: {
    title: 'Continue?',
    body: 'Choose the next step.',
    options: ['Yes', 'No'],
  },
  update_self: { instructions: 'Use short summaries.' },
}
const enabled = Boolean(process.env.TEST_MONGODB_URI)
const wasEnabled = config.mexericaEngineEnabled

useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'EDITOR', team: { id: teamId } }) })
useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useTokenRevocation({ isTokenRevoked: () => Promise.resolve(false) })

async function setup(overrides: Partial<AgentConversation> = {}, active: Partial<AgentRun> = {}) {
  const doc = { ...bot, ...overrides }

  await agentConversations().replaceOne({ sessionId }, doc, { upsert: true, ignoreUndefined: true })
  agentRuns.set(streamId, {
    userId,
    sessionId,
    streamId,
    createdAt: Date.now(),
    done: false,
    channelIds: [],
    ...active,
  } as AgentRun)
}

async function token(overrides: Partial<Parameters<typeof mintPreviewMcpToken>[0]> = {}) {
  return mintPreviewMcpToken({
    userId,
    teamId,
    sessionId,
    conversationOwnerUserId: userId,
    apiOrigin: 'https://test.invalid',
    engine: grant,
    turnKey: turn,
    turnOrigin: 'user',
    humanTurn: true,
    ownerRequestId: ownerMessage,
    ...overrides,
  })
}

async function request(bearer: string, name: string, args: object = {}, method = 'tools/call') {
  const response = await agentSessions.request(`/${sessionId}/teams/${teamId}/mcp-tools`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { name, arguments: args } }),
  })

  const body = (await response.json()) as {
    jsonrpc?: '2.0'
    id?: number
    result?: ToolResult | { tools: unknown[] }
  }

  return { status: response.status, body }
}

function declined(result: Awaited<ReturnType<typeof request>>) {
  if (result.status === 200) expect(result.body.result).toHaveProperty('isError', true)
  else expect(result.status).toBe(403)
}

async function noActions(bearer: string) {
  declined(await request(bearer, 'engine_authorize', { runtimeId }))
  for (const [name, args] of Object.entries(actions)) {
    const result = await request(bearer, name, args)

    declined(result)
    if (result.status === 200) expect(result.body.result).not.toEqual(actionRefusal)
  }
}

const actionRefusal = toolError('This action is unavailable for this conversation.')
const turnRefusal = toolError('This turn is unavailable.')
const authorized = toolResult({ authorized: true })

async function expectExistingActions(bearer: string, authorization: ToolResult) {
  expect(await request(bearer, 'engine_authorize', { runtimeId })).toEqual({
    status: 200,
    body: { jsonrpc: '2.0', id: 1, result: authorization },
  })
  for (const [name, args] of Object.entries(actions))
    expect((await request(bearer, name, args)).body.result).toEqual(actionRefusal)
}

describe.skipIf(!enabled)('Engine • own private Bot on the authenticated MCP route', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    config.mexericaEngineEnabled = true
    await connectDb()
  })
  afterAll(async () => {
    config.mexericaEngineEnabled = wasEnabled
    agentRuns.delete(streamId)
    await agentConversations().deleteOne({ sessionId })
    await closeDb()
  })

  test('admits the owner’s direct turn and retains exactly the four existing handlers', async () => {
    await setup({ claudeCodePreviewContext: {} })
    await persistPreviewTurnContext(
      {
        sessionId,
        teamId,
        userId,
        actorUserId: userId,
        origin: 'user',
        signedIn: true,
        humanTurn: true,
        localToolsEnabled: false,
        run: agentRuns.get(streamId)!,
        messages: [
          {
            id: ownerMessage,
            role: 'user',
            parts: [{ type: 'text', text: 'Hello' }],
            metadata: {
              version: 1,
              source: 'nuphos',
              sender: { type: 'user', id: userId, displayName: 'Test' },
              sentAt: new Date().toISOString(),
            },
          },
        ],
      } as PreviewChatTurnArgs,
      turn,
    )
    expect(
      (await agentConversations().findOne({ sessionId }))?.claudeCodePreviewContext,
    ).toMatchObject(preview)
    const bearer = await token()

    await expectExistingActions(bearer, authorized)
    expect(await request(bearer, '', {}, 'tools/list')).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 1, result: { tools: [] } },
    })
    for (const name of [
      'plugin_propose',
      'engine_plan_capabilities',
      'plugin_destinations',
      'plugin_status',
      'local_exec',
    ])
      expect((await request(bearer, name)).body.result).toEqual(toolError(`Unknown tool: ${name}`))
  })

  for (const [label, patch, authorization] of [
    ['a conversation without a Bot', { avatar: undefined }, turnRefusal],
    ['an archived Bot', { archivedAt: new Date() }, turnRefusal],
    ['an external Bot', { external: 'slack' }, authorized],
    ['a child Bot', { parentSessionId: randomUUID() }, authorized],
  ] satisfies [string, Partial<AgentConversation>, ToolResult][])
    test(`preserves the previous contract for ${label}`, async () => {
      await setup(patch)
      await expectExistingActions(await token(), authorization)
    })

  const botVariants = {
    Berga: { metadata: { source: BERGA_SOURCE } },
    'Bot de outra pessoa': { userId: other },
    'Bot público': { public: true },
    'Bot delegado': { delegation: { requestId: randomUUID(), promptHash: 'fixture' } },
    'Bot com participante': { participantIds: [other] },
    'Bot compartilhado': { generalAccess: 'view' },
  } satisfies Record<string, Partial<AgentConversation>>

  for (const [label, patch] of Object.entries(botVariants))
    test(`does not admit ${label}`, async () => {
      await setup(patch)
      await noActions(await token())
    })

  const turnVariants = {
    'nonhuman turn': { activeTurnHuman: undefined },
    'request without direct provenance': { notebookSource: undefined },
    'request from a different source': { ownerRequestId: 'other-request' },
    'a different run': { notebookSource: { messageId: ownerMessage, streamId: 'another-run' } },
    'a channel wake': { notebookSource: { ...preview.notebookSource!, channelId: randomUUID() } },
    'a scheduled turn': { activeScheduledTriggerId: randomUUID() },
  } satisfies Record<string, Record<string, unknown>>

  for (const [label, patch] of Object.entries(turnVariants))
    test(`refuses ${label}`, async () => {
      await setup({ claudeCodePreviewContext: { ...preview, ...patch } })
      await noActions(await token())
    })

  test('refuses the same Bot’s trigger, a different actor, or a run with a chat channel', async () => {
    await setup({ claudeCodePreviewContext: { ...preview, activeTurnOrigin: 'trigger' } })
    await noActions(await token({ turnOrigin: 'trigger' }))
    await setup()
    await noActions(await token({ userId: other }))
    await setup(
      {},
      {
        trace: {
          userId: other,
          requestId: turn,
          sessionId,
          teamId,
          streamId,
          route: '/agent/chat',
          method: 'POST',
        },
      },
    )
    await noActions(await token())
    await setup({}, { channelIds: [randomUUID()] })
    await noActions(await token())
    await setup({}, { done: true })
    await noActions(await token())
  })

  test('refuses missing or stale grant and turn, and a different runtime', async () => {
    await setup()
    for (const engine of [
      undefined,
      { ...grant, turn: 'different-turn' },
      { ...grant, runtime: runtimeId.replace('fixture', 'other') },
      { ...grant, channels: [randomUUID()] },
    ] satisfies (ChatGrant | undefined)[])
      await noActions(await token({ engine }))
    await noActions(await token({ turnKey: undefined }))
    await noActions(await token({ turnOrigin: undefined }))
    await noActions(await token({ turnKey: 'different-turn' }))
    await noActions(await token({ turnOrigin: 'trigger' }))
    declined(await request(await token(), 'engine_authorize', { runtimeId, extra: true }))
  })
})
