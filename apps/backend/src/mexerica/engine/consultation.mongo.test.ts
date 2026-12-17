import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { binding } from './consultation'
import { consultationRoutes } from './consultation-routes'
import {
  currentRequest,
  openRequest,
  reconcile,
  revokeRequest,
  takeConsultation,
} from './consultation-store'
import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'
import { bot, embedded, owner } from './test-installations'

import type { ConsultationRuntime } from './consultation-routes'
import type { AuthVariables } from '@/middleware/auth'

const teamId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const mongo = test.skipIf(!process.env.TEST_MONGODB_URI)
const sessions: string[] = []
const limit = { units: 10, tokens: 4 }
const budget = { units: 20, tokens: 8 }
const versions = () => ({ replicas: [1, 1], executors: [1] })

useEnabledEngine()
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'EDITOR' }) })
beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentConversations().deleteMany({ sessionId: { $in: sessions } })
  await closeDb()
})

test('a server with no mediator or incomplete version coverage never offers consultation', () => {
  expect(consultationRoutes().capability()).toEqual({})
  for (const outOfDate of [
    { replicas: [1, 0], executors: [1] },
    { replicas: [1], executors: [] },
    { replicas: [], executors: [1] },
  ])
    expect(
      consultationRoutes({
        versions: () => outOfDate,
        grants: () => Promise.resolve([]),
      }).capability(),
    ).toEqual({})
})

async function setup(total = budget) {
  const sessionId = randomUUID()
  const turnId = randomUUID()
  const turn = {
    sessionId,
    teamId,
    turnId,
    userId: owner,
    requestId: randomUUID(),
    runtimeId: embedded.id,
    generation: 1,
    connectionRevision: 'fixture',
    deadline: Date.now() + 60000,
  }
  const row = {
    ...bot(sessionId),
    teamId,
    agentRuntime: ENGINE as typeof ENGINE,
    runtimeId: turn.runtimeId,
    generalAccess: 'none' as const,
    claudeCodePreviewContext: {
      activeTurnKey: turnId,
      ownerRequestId: turn.requestId,
      activeTurnOrigin: 'user' as const,
    },
  }

  sessions.push(sessionId)
  await agentConversations().insertOne(row)
  await openRequest(turn, total, limit)
  const entered = Promise.withResolvers<AbortSignal>()
  const reply = Promise.withResolvers<string>()
  const calls: string[] = []
  const grant = {
    turn,
    maximum: limit,
    source: 'app' as 'app' | 'voice' | 'automation',
    connection: 'server' as 'server' | 'local',
    mode: 'automatic' as 'automatic' | 'full',
    aiConsent: true,
    delegated: true,
    consult: async (excerpt: string, signal: AbortSignal) => {
      calls.push(excerpt)
      entered.resolve(signal)
      const text = await reply.promise

      return { text, receipt: { operation: `${binding(turn)}:consultation`, units: 5, tokens: 2 } }
    },
  }
  const runtime: ConsultationRuntime = { versions, grants: () => Promise.resolve([grant, grant]) }
  const routes = consultationRoutes(runtime)
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    const role = c.req.header('role')

    c.set('userId', role === 'other' ? 'other' : owner)
    if (role !== 'cli') c.set('sessionId', 'app')
    if (role === 'agent') c.set('agentRun', true)
    await next()
  })
  app.onError((e, c) => c.json({ error: 'denied' }, e instanceof AppError ? e.status : 500))
  app.route('/bots', routes.app)
  const target = { teamId, turnId, version: 1 }
  const input = { ...target, excerpt: 'Only this selection', consent: true }
  const post = (body: unknown = input, role = 'owner', stop = false) =>
    app.request(`/bots/${sessionId}/consultation${stop ? '/stop' : ''}`, {
      method: 'POST',
      headers: { role, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const get = (version = 1) =>
    app.request(`/bots/consultations?teamId=${teamId}&version=${String(version)}`)

  return {
    grant,
    turn,
    runtime,
    get,
    post,
    input,
    target,
    entered,
    reply,
    calls,
    capability: routes.capability,
  }
}

async function until(check: () => Promise<boolean>) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return
    await Bun.sleep(20)
  }
  throw new Error('Expected state not reached')
}

mongo(
  'one authorized excerpt, one projected item and one delivery to the original turn',
  async () => {
    const { get, post, turn, entered, reply, calls, capability } = await setup()
    const { sessionId, turnId } = turn

    expect(capability()).toEqual({ engineConsultation: 1 })
    expect(await (await get()).json()).toEqual({ eligible: [{ sessionId, turnId }], items: [] })
    expect(
      (await Promise.all([post(), post()])).map((r) => r.status).sort((a, b) => a - b),
    ).toEqual([200, 409])
    await entered.promise
    expect(calls).toEqual(['Only this selection'])
    expect((await currentRequest(turn))?.remaining).toEqual({ units: 0, tokens: 0 })
    reply.resolve('é'.repeat(256))
    await until(async () => (await currentRequest(turn))?.item?.status === 'completed')
    const list = await get()

    expect(list.headers.get('Cache-Control')).toBe('no-store')
    expect(await list.json()).toEqual({
      eligible: [],
      items: [
        {
          sessionId,
          turnId,
          status: 'completed',
          startedAt: expect.any(String),
          finishedAt: expect.any(String),
          result: 'é'.repeat(256),
          reserved: 0,
          confirmed: 5,
        },
      ],
    })
    expect(await takeConsultation({ ...turn, generation: 2 })).toBeNull()
    expect(await takeConsultation(turn)).toEqual({
      role: 'agent',
      readExternal: true,
      text: 'é'.repeat(256),
    })
    expect(await takeConsultation(turn)).toBeNull()
    expect(await agentConversations().countDocuments({ parentSessionId: sessionId })).toBe(0)
    expect(JSON.stringify(await currentRequest(turn))).not.toContain('Only this selection')
  },
)

mongo('deny old apps, automation, changed scope, implicit data and missing consent', async () => {
  const { get, post, grant, input, calls, runtime } = await setup()

  expect((await get(0)).status).toBe(409)
  for (const role of ['cli', 'agent', 'other']) expect((await post(input, role)).ok).toBeFalse()
  for (const patch of [
    { teamId: 'other' },
    { version: 0 },
    { consent: false },
    { turnId: 'other' },
    { history: 'copy' },
    { excerpt: ' x' },
    { excerpt: 'é'.repeat(1025) },
    { excerpt: `sk-${'x'.repeat(40)}` },
    { tools: [] },
  ])
    expect((await post({ ...input, ...patch })).ok).toBeFalse()
  for (const source of ['voice', 'automation'] as const) {
    grant.source = source
    expect((await post()).status).toBe(409)
  }
  grant.source = 'app'
  grant.connection = 'local'
  expect((await post()).status).toBe(409)
  grant.connection = 'server'
  grant.mode = 'full'
  expect((await post()).status).toBe(409)
  grant.mode = 'automatic'
  grant.aiConsent = false
  expect((await post()).ok).toBeFalse()
  grant.aiConsent = true
  grant.delegated = false
  expect((await post()).ok).toBeFalse()
  grant.delegated = true
  runtime.versions = () => ({ replicas: [1], executors: [0] })
  expect((await post()).status).toBe(404)
  runtime.versions = versions
  config.mexericaEngineEnabled = false
  expect((await get()).status).toBe(404)
  expect(calls).toEqual([])
})

mongo('a new turn cannot replace an unsettled or active request', async () => {
  const { turn } = await setup()
  const next = { ...turn, turnId: randomUUID(), generation: turn.generation + 1 }

  await agentConversations().updateOne(
    { sessionId: turn.sessionId },
    { $set: { 'claudeCodePreviewContext.activeTurnKey': next.turnId } },
  )
  await expect(openRequest(next, budget, limit)).rejects.toThrow()
  await revokeRequest(turn)
  await expect(openRequest(next, budget, limit)).rejects.toThrow()
  await reconcile(turn, 'parent', { ...limit, operation: `${binding(turn)}:parent` })
  await openRequest(next, budget, limit)
  expect(await currentRequest(turn)).toBeUndefined()
  expect((await currentRequest(next))?.remaining).toEqual(limit)
})

mongo(
  'another request cannot stop or receive a late reply, even with a copied parent',
  async () => {
    const { post, target, turn, entered, reply } = await setup()

    expect((await post()).ok).toBeTrue()
    const signal = await entered.promise

    expect((await post(target, 'other', true)).ok).toBeFalse()
    expect((await post(target, 'owner', true)).ok).toBeTrue()
    await until(() => Promise.resolve(signal.aborted))
    const row = await agentConversations().findOne(
      { sessionId: turn.sessionId },
      { projection: { _id: 0 } },
    )
    const copy = randomUUID()

    if (!row) throw new Error('Missing parent')
    sessions.push(copy)
    await agentConversations().insertOne({ ...row, sessionId: copy })
    expect(await currentRequest({ ...turn, sessionId: copy })).toBeUndefined()
    reply.resolve('late')
    await until(async () => Boolean((await currentRequest(turn))?.receipt))
    expect((await currentRequest(turn))?.item?.status).toBe('stopped')
    expect(await takeConsultation(turn)).toBeNull()
    expect((await post()).ok).toBeFalse()
  },
)

mongo('the closing turn, lost consent and rejected output cannot notify a new turn', async () => {
  for (const mode of ['end', 'consent', 'secret', 'large', 'revoked']) {
    const { post, turn, entered, reply, grant } = await setup()

    expect((await post()).ok).toBeTrue()
    await entered.promise
    if (mode === 'end') await clearConversationPreviewTurn(turn.sessionId, teamId, turn.turnId)
    if (mode === 'consent') grant.aiConsent = false
    if (mode === 'revoked') await revokeRequest(turn)
    const invalid = mode === 'secret' ? `sk-${'x'.repeat(40)}` : 'é'.repeat(257)

    reply.resolve(['secret', 'large'].includes(mode) ? invalid : 'late')
    await until(async () =>
      Boolean(
        await agentConversations().countDocuments({
          sessionId: turn.sessionId,
          'mexericaEngineRequest.receipt': { $exists: true },
        }),
      ),
    )
    await until(async () => (await currentRequest(turn))?.item?.status !== 'running')
    expect(await takeConsultation(turn)).toBeNull()
    expect(await takeConsultation({ ...turn, turnId: randomUUID() })).toBeNull()
  }
})

mongo(
  'parent and consultation share one ceiling; ambiguous use remains held and excess freezes the request',
  async () => {
    const { turn, post, get, entered, reply } = await setup({ units: 16, tokens: 6 })
    const receipt = { operation: `${binding(turn)}:parent`, units: 5, tokens: 2 }

    expect(await (await get()).json()).toEqual({ eligible: [], items: [] })
    expect((await post()).status).toBe(409)
    await reconcile(turn, 'parent', receipt)
    await expect(reconcile(turn, 'parent', receipt)).rejects.toThrow()
    await expect(openRequest(turn, budget, limit)).rejects.toThrow()
    expect((await post()).ok).toBeTrue()
    await entered.promise
    reply.reject(new Error('Unknown usage'))
    await until(async () => (await currentRequest(turn))?.item?.status === 'failed')
    expect((await currentRequest(turn))?.remaining).toEqual({ units: 1, tokens: 0 })
    await expect(
      reconcile(turn, 'consultation', {
        ...receipt,
        operation: `${binding(turn)}:consultation`,
        units: 11,
      }),
    ).rejects.toThrow()
    expect(await currentRequest(turn)).toBeUndefined()
  },
)
