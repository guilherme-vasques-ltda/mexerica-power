import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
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
import { createCapy } from '@/mexerica/plugins/rest-capy'
import { perform } from '@/mexerica/plugins/routes'
import { services } from '@/mexerica/plugins/runtime'
import { pluginConnections, pluginPlans, pluginReads } from '@/mexerica/plugins/store'
import { createAgentRun } from '@/routes/agent/run-registry'
import { agentSessions } from '@/routes/agent-sessions'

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
const modes = ['desktop', 'vps'] as const
const brokenRecords = ['gap', 'reverse', 'no-end', 'swap', 'resumed'] as const

type Mode = (typeof modes)[number]
type BrokenRecord = (typeof brokenRecords)[number]
type RecordFrame = {
  turnKey: string
  events: { seq: number; name: string }[]
  end?: { lastSeq: number; proposalId: string }
}

function alter(record: RecordFrame, scene: Exclude<BrokenRecord, 'resumed'>) {
  switch (scene) {
    case 'gap':
      record.events[0]!.seq++
      break
    case 'reverse':
      record.events.reverse()
      break
    case 'no-end':
      delete record.end
      break
    case 'swap':
      record.turnKey = randomUUID()
      break
  }
}

useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: teamId } }) })
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useTokenRevocation({ isTokenRevoked: async () => false })

async function turn(instanceId: string, human = true, channels: string[] = []) {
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
    channels.length
      ? { $set: { runtimeId, claudeCodePreviewContext: marker, parentSessionId: 'fixture-parent' } }
      : { $set: { runtimeId, claudeCodePreviewContext: marker }, $unset: { parentSessionId: '' } },
  )

  expect(updated.matchedCount).toBe(1)
  agentRuns.set('plan-test', createAgentRun(userId, sessionId, streamId))
  const engine = { turn: turnKey, runtime: runtimeId, channels }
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
  const input = (steps = 1) => ({
    project: destination.name,
    steps: Array.from({ length: steps }, (_, index) => ({
      destination: destination.id,
      prompt: `Review the fixture checkout (${String(index + 1)})`,
      result: false,
      ...(index ? { after: index - 1 } : {}),
    })),
  })
  const rows = () => h.deps.store.plans(scope, sessionId)
  const ownerAction = (op: unknown) => perform(services, scope, op)
  const setRule = (limits: typeof rule | null) =>
    ownerAction({ kind: 'autoDispatch', id: destination.id, botId: sessionId, rule: limits })
  const run = (id: string) => advance(services, scope, id)
  const read = (id: string) => h.deps.store.find(scope, id)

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
  })
  beforeEach(async () => {
    await pluginPlans().deleteMany(scope)
    await pluginConnections().deleteMany(scope)
    destination = await h.connect('capy')
    h.launches.length = 0
    h.stops.length = 0
    h.service.status = async (remote) => ({ ...remote, status: 'running' })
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

  async function enableRule(limits = rule) {
    const grant = await turn(`engine-${randomUUID()}`)

    expect(
      (await call(grant.token, 'engine_plan_capabilities', { versions: [1] })).result
        .structuredContent,
    ).toMatchObject({ planTurn: 1 })
    await setRule(limits)
  }

  async function model(mode: Mode, scene = 'only', steps = 1) {
    const before = new Set((await rows()).map((plan) => plan.id))
    const seen: { name: string; result?: Result }[] = []
    const compatibility = scene === 'old-host' || scene === 'old-server'
    let replay: Result | undefined
    let instance: string
    let grant: Awaited<ReturnType<typeof turn>>
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)

        if (url.pathname.startsWith('/fixture/')) {
          instance = url.pathname.split('/').at(-1)!
          grant = await turn(instance, true, compatibility ? [chatId] : [])

          return Response.json({ ...grant, input: input(steps), chatId })
        }
        const frame = (await request.json()) as {
          params: {
            name: string
            arguments: Record<string, unknown>
            _meta?: { planTurn?: RecordFrame }
          }
        }
        const { name, _meta } = frame.params

        if (scene === 'old-server' && name === 'engine_plan_capabilities') {
          if (request.headers.get('authorization') !== `Bearer ${grant.token}`)
            return new Response(null, { status: 401 })
          const auth = await call(grant.token, 'engine_authorize', { runtimeId: grant.runtimeId })

          expect(auth.result.structuredContent).toMatchObject({ authorized: true })
          seen.push({ name })

          return Response.json({
            jsonrpc: '2.0',
            id: 1,
            result: toolError('Unknown tool: engine_plan_capabilities'),
          })
        }
        url.pathname = url.pathname.replace(/^\/agent-sessions/u, '')

        const fault =
          scene === 'arguments-only' ? scene : brokenRecords.find((kind) => kind === scene)

        if (name === 'plugin_propose' && fault) {
          expect(_meta?.planTurn).toBeDefined()
          if (fault === 'arguments-only') {
            frame.params.arguments.nativeTurn = _meta!.planTurn
            delete _meta!.planTurn
          } else if (fault === 'resumed')
            expect(
              (await call(grant.token, 'engine_plan_capabilities', { versions: [1] })).result
                .structuredContent,
            ).toMatchObject({ planTurn: 1, proposalId: _meta?.planTurn?.end?.proposalId })
          else alter(_meta!.planTurn!, fault)
        }
        const forward = () =>
          agentSessions.fetch(
            new Request(url.href, {
              method: request.method,
              headers: request.headers,
              body: JSON.stringify(frame),
            }),
          )
        const response = await forward()
        const { result } = (await response.clone().json()) as { result: Result }

        seen.push({ name, result })
        if (name === 'plugin_propose' && scene === 'replay') {
          const repeat = (await (await forward()).json()) as { result: Result }

          replay = repeat.result
        }

        return response
      },
    })
    const fixture = fileURLToPath(
      new URL(
        '../../../../desktop/local-runtime/mexerica/engine/test-plan-model.mjs',
        import.meta.url,
      ),
    )

    try {
      const legacy = scene === 'old-host' ? process.env.MEXERICA_PLAN_LEGACY_ROOT : undefined

      if (scene === 'old-host' && !legacy)
        throw new Error('Set MEXERICA_PLAN_LEGACY_ROOT to the prepared pre-negotiation checkout')
      const builtCore = legacy
        ? resolve(legacy, 'engine/core.mjs')
        : (process.env.MEXERICA_PLAN_ENGINE_FILE ??
          resolve('../desktop/node_modules/.cache/mexerica-engine/core.mjs'))
      const child = Bun.spawn(
        [
          'node',
          fixture,
          String(server.url).replace(/\/$/u, ''),
          teamId,
          mode,
          scene,
          builtCore,
          ...(legacy ? [resolve(legacy)] : []),
        ],
        {
          stdout: 'ignore',
          stderr: 'pipe',
        },
      )
      const errors = await new Response(child.stderr).text()

      expect(await child.exited, errors).toBe(0)
      const proposal = seen.find(({ name }) => name === 'plugin_propose')?.result

      if (scene === 'arguments-only') expect(proposal?.isError).toBe(true)
      if (scene === 'replay') {
        expect(proposal?.structuredContent).toMatchObject({ approval: 'sent_by_rule' })
        expect(replay?.isError).toBe(true)
      }
      if (scene === 'topic' || scene === 'answer')
        expect(seen.map(({ name }) => name).filter((name) => name !== 'engine_authorize')).toEqual(
          [],
        )
      if (compatibility) {
        const actions = seen.filter(({ name }) => !name.startsWith('engine_'))

        expect(actions.map(({ name }) => name)).toEqual([
          'channel_read',
          'channel_post',
          'request_user_decision',
          'update_self',
        ])
        expect(actions.slice(0, 3).map(({ result }) => result?.structuredContent)).toMatchObject([
          { messages: expect.any(Array) },
          { posted: true },
          { asked: true, applied: false },
        ])
        expect(actions[3]?.result).toMatchObject({
          isError: true,
          content: [
            { type: 'text', text: 'Ask the owner to edit these instructions in Bot details.' },
          ],
        })
        expect(seen.filter(({ name }) => name === 'engine_plan_capabilities')).toHaveLength(
          scene === 'old-host' ? 0 : 1,
        )
        if (scene === 'old-host') {
          const direct = await turn(instance!)

          expect((await call(direct.token, 'plugin_propose', input())).result.isError).toBe(true)
        }
      }
      const created = (await rows()).filter((p) => !before.has(p.id))

      expect(created.length).toBeLessThanOrEqual(1)

      return created[0]
    } finally {
      await server.stop(true)
    }
  }

  for (const mode of modes) {
    test(`${mode}: card by default, evidence persisted before approval, and identical replay sends only once`, async () => {
      const draft = await model(mode)

      expect(draft).toMatchObject({ state: 'draft', sessionId: chatId })
      expect(draft?.nativeTurn?.events).toEqual([{ seq: 1, name: 'plugin_propose' }])
      await run(draft!.id)
      expect(h.launches).toEqual([])
      await enableRule()
      const save = services.store.save.bind(services.store)
      const prior: unknown[] = []

      using capture = spyOn(services.store, 'save').mockImplementation(
        async (owner, plan, next) => {
          if (plan.sentByRule && plan.state === 'active' && next === plan.approvedAt)
            prior.push(await read(plan.id))

          return save(owner, plan, next)
        },
      )
      const sent = await model(mode, 'replay')

      expect(sent).toMatchObject({ sentByRule: true, state: 'active', sessionId: chatId })
      expect(sent?.nativeTurn).toMatchObject({ sessionId, events: draft?.nativeTurn?.events })
      expect(prior).toMatchObject([{ state: 'draft', nativeTurn: sent!.nativeTurn }])
      expect(capture).toHaveBeenCalled()
      await run(sent!.id)
      await run(sent!.id)
      expect(h.launches).toEqual(input().steps.map(({ prompt }) => prompt))
    }, 20_000)

    test(`${mode}: stop then idle and disabling the rule each block the dependent step`, async () => {
      await enableRule({ ...rule, maxPerDay: 6 })
      for (const stop of [true, false]) {
        const sends = h.launches.length

        h.service.status = async (remote) => ({ ...remote, status: 'running' })
        const sent = await model(mode, 'only', 2)

        expect(sent).toMatchObject({ sentByRule: true, state: 'active' })
        await run(sent!.id)
        expect((await read(sent!.id)).steps).toMatchObject([
          { status: 'running' },
          { status: 'queued' },
        ])
        if (stop) {
          const view = await ownerAction({ kind: 'stop', id: sent!.id, index: 0 })
          const request = view.plans.find((plan) => plan.action === 'stop')!

          await ownerAction({ kind: 'confirm', id: request.id, revision: request.revision })
          await run(request.id)
          expect(h.stops).toHaveLength(1)
        } else await setRule(null)
        const idle = createCapy(async (_provider, _token, path) => ({
          id: path.split('/').at(-1),
          projectId: 'test',
          status: 'idle',
        }))

        h.service.status = (remote) =>
          idle.status({ provider: 'capy', project: 'test' }, 'fake', remote, false)
        await run(sent!.id)
        await run(sent!.id)
        expect((await read(sent!.id)).steps).toMatchObject([
          { status: 'completed' },
          { status: 'cancelled' },
        ])
        expect(h.launches.slice(sends)).toEqual(input().steps.map(({ prompt }) => prompt))
      }
    }, 25_000)

    test(`${mode}: step and daily limits hold a card with no sends from either held plan`, async () => {
      await enableRule({ ...rule, maxSteps: 1, maxPerDay: 1 })
      const steps = await model(mode, 'only', 2)

      expect(steps).toMatchObject({ state: 'draft', heldBy: 'steps' })
      await run(steps!.id)
      expect(h.launches).toEqual([])
      const sent = await model(mode)

      expect(sent).toMatchObject({ sentByRule: true })
      await run(sent!.id)
      const daily = await model(mode)

      expect(daily).toMatchObject({ state: 'draft', heldBy: 'daily' })
      await run(daily!.id)
      expect(h.launches).toEqual(input().steps.map(({ prompt }) => prompt))
    }, 25_000)

    test(`${mode}: invalid or resumed evidence and either version mismatch never send`, async () => {
      await enableRule()
      for (const scene of [...brokenRecords, 'read', 'refused', 'second']) {
        const draft = await model(mode, scene)

        expect(draft, scene).toMatchObject({ state: 'draft', heldBy: 'unrecorded' })
        if (brokenRecords.some((kind) => kind === scene)) expect(draft?.nativeTurn).toBeUndefined()
        await run(draft!.id)
        await pluginPlans().deleteOne({ ...scope, _id: draft!.id })
      }
      expect(await model(mode, 'arguments-only')).toBeUndefined()
      expect(await model(mode, 'old-host')).toBeUndefined()
      expect(await model(mode, 'old-server')).toBeUndefined()
      expect(await model(mode, 'topic')).toBeUndefined()
      expect(await model(mode, 'answer')).toBeUndefined()
      expect(h.launches).toEqual([])
    }, 65_000)
  }

  test('only human turns can propose; invalid, resumed or missing records stay on the card', async () => {
    await enableRule()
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
