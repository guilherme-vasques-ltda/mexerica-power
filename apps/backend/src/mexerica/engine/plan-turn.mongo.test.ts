import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { agentRuns } from '@/lib/agent/run-admission'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb } from '@/lib/db'
import { toolError } from '@/lib/mcp/protocol'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { harness, rule } from '@/mexerica/plugins/auto-dispatch.fixture'
import { advance } from '@/mexerica/plugins/dispatch'
import { services } from '@/mexerica/plugins/runtime'
import { perform } from '@/mexerica/plugins/routes'
import { pluginConnections, pluginPlans, pluginReads } from '@/mexerica/plugins/store'
import { agentSessions } from '@/routes/agent-sessions'
import { createAgentRun } from '@/routes/agent/run-registry'

import { authorizedBot } from './turn-check'

const h = harness(new ObjectId().toHexString())
const { userId, teamId } = h.owner
const sessionId = h.who.botId
const chatId = randomUUID()
const scope = { userId, teamId }
const device = 'test-device'
const oldServices = { ...services }
const oldEngine = config.mexericaEngineEnabled
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const isolate = Boolean(process.env.TEST_MONGODB_URI && process.env.MEXERICA_PLAN_MODEL_TEST)

useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: teamId } }) })
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useTokenRevocation({ isTokenRevoked: async () => false })

async function turn(instanceId: string, human = true) {
  const runtimeId = `local_${userId}_${device}_mexerica-engine_${instanceId}`
  const turnKey = randomUUID()
  const streamId = randomUUID()
  const marker = {
    activeTurnKey: turnKey,
    activeTurnOrigin: 'user' as const,
    ...(human ? { activeTurnHuman: true as const } : {}),
    ownerRequestId: turnKey,
    notebookSource: { messageId: turnKey, streamId },
  }

  const updated = await agentConversations().updateOne(
    { userId, sessionId },
    { $set: { runtimeId, claudeCodePreviewContext: marker } },
  )

  expect(updated.matchedCount).toBe(1)
  agentRuns.set('plan-test', createAgentRun(userId, sessionId, streamId))
  const engine = { turn: turnKey, runtime: runtimeId, channels: [] }
  const ctx = await resolvePreviewToolContext({ ...scope, sessionId })

  expect(ctx).toMatchObject({ agentRuntime: 'mexerica-engine', turnKey })
  expect(Boolean(await authorizedBot(ctx, engine))).toBe(true)
  const token = await mintPreviewMcpToken({
    userId,
    teamId,
    sessionId,
    conversationOwnerUserId: userId,
    apiOrigin: 'http://127.0.0.1',
    turnKey,
    turnOrigin: 'user',
    engine,
  })

  return { token, runtimeId, turnKey }
}

const route = `/${sessionId}/teams/${teamId}/mcp-tools`

type Result = {
  isError?: boolean
  structuredContent: Record<'sessionId' | 'turnKey' | 'proposalId' | 'planId', string> & {
    planTurn?: number
  }
}
const call = async (token: string, name: string, args: object, record?: unknown) => {
  const response = await agentSessions.request(route, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args, _meta: { planTurn: record } },
    }),
  })

  return (await response.json()) as { result: Result; error?: unknown }
}

describe.skipIf(!isolate)('native plan contract over the real authenticated MCP route', () => {
  let destination: Awaited<ReturnType<typeof h.connect>>
  const input = () => ({
    project: destination.name,
    steps: [{ destination: destination.id, prompt: 'Revisar o checkout de teste', result: false }],
  })
  const rows = () => h.deps.store.plans(scope, sessionId)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    config.mexericaEngineEnabled = true
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32)
    await connectDb()
    Object.assign(services, h.deps, { identify: oldServices.identify })
    const base = {
      ...scope,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    }

    await agentConversations().insertMany([
      {
        ...base,
        sessionId,
        generalAccess: 'none',
        avatar: 'bot',
        title: 'Bento',
        agentRuntime: 'mexerica-engine',
      },
      {
        ...base,
        sessionId: chatId,
        generalAccess: 'none',
        kind: 'channel',
        title: 'Bento',
        agentSessionIds: [sessionId],
      },
    ])
    destination = await h.connect('capy')
  })
  afterAll(async () => {
    Object.assign(services, oldServices)
    agentRuns.delete('plan-test')
    config.mexericaEngineEnabled = oldEngine
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    await pluginConnections().deleteMany(scope)
    await pluginPlans().deleteMany(scope)
    await pluginReads().deleteMany(scope)
    await agentConversations().deleteMany(scope)
    await closeDb()
  })

  async function model(mode: 'desktop' | 'vps', scene: string) {
    const before = new Set((await rows()).map((plan) => plan.id))
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)

        if (url.pathname.startsWith('/fixture/')) {
          const grant = await turn(url.pathname.split('/').at(-1)!)

          return Response.json({ ...grant, input: input(), chatId })
        }
        if (scene === 'legacy') {
          const frame = (await request.clone().json()) as { params?: { name?: string } }

          if (frame.params?.name === 'engine_plan_capabilities')
            return Response.json({
              jsonrpc: '2.0',
              id: 1,
              result: toolError('Unknown tool: engine_plan_capabilities'),
            })
        }
        url.pathname = url.pathname.replace(/^\/agent-sessions/u, '')

        return agentSessions.fetch(new Request(url.href, request))
      },
    })
    const fixture = fileURLToPath(
      new URL(
        '../../../../desktop/local-runtime/mexerica/engine/test-plan-model.mjs',
        import.meta.url,
      ),
    )

    try {
      const builtCore = process.env.MEXERICA_PLAN_ENGINE_FILE
      const child = Bun.spawn(
        [
          'node',
          fixture,
          String(server.url).replace(/\/$/u, ''),
          teamId,
          mode,
          scene,
          ...(builtCore ? [builtCore] : []),
        ],
        {
          stdout: 'ignore',
          stderr: 'pipe',
        },
      )
      const errors = await new Response(child.stderr).text()

      expect(await child.exited, errors).toBe(0)

      return (await rows()).find((p) => !before.has(p.id))
    } finally {
      await server.stop(true)
    }
  }

  test('the verified worker defaults to a card and sends once per Desktop or VPS turn with a rule', async () => {
    const draft = await model('desktop', 'only')

    expect(draft).toMatchObject({ state: 'draft', sessionId: chatId })
    expect(draft?.nativeTurn?.events).toEqual([{ seq: 1, name: 'plugin_propose' }])
    expect(h.launches).toEqual([])
    await perform(services, scope, {
      kind: 'autoDispatch',
      id: destination.id,
      botId: sessionId,
      rule: { ...rule, maxPerDay: 3 },
    })
    for (const [count, mode] of (['desktop', 'vps'] as const).entries()) {
      const sent = await model(mode, 'only')

      expect(sent).toMatchObject({ sentByRule: true, state: 'active', sessionId: chatId })
      expect(sent?.nativeTurn).toMatchObject({ sessionId, events: draft?.nativeTurn?.events })
      await advance(services, scope, sent!.id)
      expect(h.launches).toEqual(Array<string>(count + 1).fill(input().steps[0]!.prompt))
    }
  }, 20_000)

  test('other tool attempts, a second call in the same batch, and an old server do not send', async () => {
    for (const scene of ['read', 'refused', 'second']) {
      const plan = await model('desktop', scene)

      expect(plan).toMatchObject({ state: 'draft', heldBy: 'unrecorded' })
    }
    expect(await model('desktop', 'legacy')).toBeUndefined()
    expect(h.launches).toHaveLength(2)
  }, 25_000)

  test('only human turns can propose; invalid, resumed or missing records stay on the card', async () => {
    const instance = `engine-${randomUUID()}`
    const old = await turn(instance)

    expect(
      (await call(old.token, 'engine_authorize', { runtimeId: old.runtimeId })).result,
    ).toMatchObject({ structuredContent: { authorized: true } })
    expect((await call(old.token, 'plugin_propose', input())).result.isError).toBe(true)
    expect(
      Object.entries(
        (await call(old.token, 'engine_plan_capabilities', { versions: [2] })).result
          .structuredContent,
      ),
    ).toEqual([['planTurn', 0]])
    for (const kind of ['gap', 'duplicate', 'reverse', 'no-end', 'swap', 'resumed', 'missing']) {
      const live = await turn(instance)
      const offer = (await call(live.token, 'engine_plan_capabilities', { versions: [1] })).result
        .structuredContent
      const { sessionId: session, turnKey, proposalId } = offer
      const event = { name: 'plugin_propose', seq: 1 }
      const record = {
        v: 1,
        sessionId: session,
        turnKey,
        proposalId,
        events: [event],
        end: { lastSeq: 1, proposalId },
      }

      if (kind === 'gap') event.seq = 2
      if (kind === 'duplicate') record.events.unshift({ ...event })
      if (kind === 'reverse') record.events.push({ name: 'channel_read', seq: 2 })
      if (kind === 'no-end') record.end.lastSeq = 0
      if (kind === 'swap') record.turnKey = old.turnKey
      if (kind === 'resumed') await call(live.token, 'engine_plan_capabilities', { versions: [1] })
      const meta = kind === 'missing' ? undefined : record
      const result = (await call(live.token, 'plugin_propose', input(), meta)).result

      expect(result.structuredContent, kind).toMatchObject({ approval: 'pending' })
      const plan = await h.deps.store.find(scope, result.structuredContent.planId)

      expect(plan.heldBy, kind).toBe('unrecorded')
      await pluginPlans().deleteOne({ ...scope, _id: plan.id })
    }
    const unattended = await turn(instance, false)

    expect((await call(unattended.token, 'plugin_propose', input())).result.isError).toBe(true)
    expect((await call(old.token, 'plugin_propose', input())).error).toBeDefined()
  }, 20_000)
})
