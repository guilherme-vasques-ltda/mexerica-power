// MEP-1912 against a real database: from the service that creates one to the turn an arrival starts,
// with only the runtime, the conversation store and identity standing in.
import '@/routes/agent'

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { createTrigger, listTriggers, updateTrigger } from '@/lib/agent/trigger-service'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTriggerRunExecute } from '@/lib/test/doubles/trigger-run-execute'
import { standingAutomation } from '@/mexerica/automation-permissions/automation'

import { createPlaceAutomationRoutes } from './routes'

import type { AgentConversation } from '@/lib/agent/db'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const conversation = {
  sessionId: 'task',
  userId: OWNER,
  teamId: TEAM,
  title: 'Casa',
  firstMessage: 'Casa',
  agentRuntime: 'claude-code',
  runtimeId: 'abcdefabcdefabcdefabcdef',
} as AgentConversation
let archivedAt: Date | undefined
const turns: { id: string; scheduledTriggerId?: string }[] = []

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  signNuphosToken: () => 'test-token',
})
useTriggerRunExecute({
  executeAgentForTrigger: async (params) => {
    turns.push({
      id: params.messages.at(-1)!.id,
      ...(params.scheduledTriggerId ? { scheduledTriggerId: params.scheduledTriggerId } : {}),
    })

    return { status: 'completed', finishReason: 'stop' }
  },
})
const cursor = () => ({
  sort: () => cursor(),
  limit: () => cursor(),
  project: () => cursor(),
  toArray: async () => [],
})

useAgentDb({
  agentMessages: () => ({ findOne: async () => null, find: () => cursor() }),
  getConversationBySessionId: async () => ({
    ...conversation,
    ...(archivedAt ? { archivedAt } : {}),
  }),
  getConversationWithMessages: async () => ({ conversation, messages: [] }),
})

const owner = { userId: OWNER, teamId: TEAM, source: 'user' as const }
const input = {
  name: 'Luzes',
  triggerType: 'place' as const,
  place: { event: 'arrive' },
  targetSessionId: 'task',
  messageTemplate: 'Acenda as luzes',
}
const refused = (work: Promise<unknown>) =>
  work.then(
    () => 'taken',
    (error: unknown) => (error instanceof AppError ? error.code : String(error)),
  )
const row = async (id: string) => (await agentTriggers().findOne({ _id: new ObjectId(id) }))!
const create = async (event = 'arrive') =>
  (await createTrigger({ ...input, place: { event } }, owner)).id!

type Caller = { userId?: string; teamId?: string; sessionId?: string | null }

/** The iPhone's notice, as whoever `caller` is. */
const crossing = (id: string, body: object, caller: Caller = {}) => {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', caller.userId ?? OWNER)
    c.set('teamId', caller.teamId ?? TEAM)
    if (caller.sessionId !== null) c.set('sessionId', caller.sessionId ?? 'phone')
    await next()
  })
  app.route('/', createPlaceAutomationRoutes())

  return app.request(`/${id}/crossings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
const arrival = { requestId: 'crossing-0001', event: 'arrive' }
const settle = async (id: string) => {
  for (let tries = 0; tries < 200 && !(await row(id)).lastRunAt; tries++) await Bun.sleep(50)
  await Bun.sleep(200)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('automations by place', () => {
  setDefaultTimeout(30_000)
  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    turns.length = 0
    archivedAt = undefined
    await agentTriggers().deleteMany({ teamId: TEAM })
    await agentConversations().deleteMany({ teamId: TEAM })
    await agentConversations().insertOne({ ...conversation })
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId: TEAM })
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('keeps only whether it waits for an arrival, and lists it in words any app shows', async () => {
    const id = await create()

    expect((await row(id)).place).toEqual({ event: 'arrive' })
    const [listed] = await listTriggers(owner)

    expect(listed).toMatchObject({
      id,
      triggerType: 'place',
      place: { event: 'arrive' },
      scheduleDescription: 'When you arrive at a place',
      nextRunAt: null,
      canRunNow: true,
    })
    await updateTrigger(id, owner, { place: { event: 'leave' } })
    expect((await listTriggers(owner))[0]?.scheduleDescription).toBe('When you leave a place')
  })

  test('where the place is never gets in, however it is sent', async () => {
    const where = { event: 'arrive', name: 'Casa', latitude: -23.5, longitude: -46.6 }

    expect(await refused(createTrigger({ ...input, place: where }, owner))).toBe('invalid_place')
    expect(await refused(createTrigger({ ...input, place: undefined }, owner))).toBe(
      'invalid_place',
    )
    const id = await create()

    expect(await refused(updateTrigger(id, owner, { place: where }))).toBe('invalid_place')
    expect((await crossing(id, { ...arrival, latitude: -23.5 })).status).toBe(400)
    expect((await crossing(id, { ...arrival, place: 'Casa' })).status).toBe(400)
    expect(turns).toEqual([])
    expect(JSON.stringify(await row(id))).not.toMatch(/Casa|23\.5|46\.6/)
  })

  test('the same notice many times starts one turn, and the next arrival another', async () => {
    const id = await create()
    const answers = await Promise.all(
      Array.from({ length: 5 }, async () => (await crossing(id, arrival)).json()),
    )

    await settle(id)
    expect(turns).toHaveLength(1)
    expect(answers.filter((answer) => !(answer as { duplicate?: true }).duplicate)).toEqual([
      { started: true },
    ])
    await crossing(id, { ...arrival, requestId: 'crossing-0002' })
    for (let tries = 0; tries < 200 && turns.length < 2; tries++) await Bun.sleep(50)
    expect(turns).toHaveLength(2)
  })

  test('its run has the limits of a scheduled one: only what the owner allowed runs alone', async () => {
    const id = await create()

    await crossing(id, arrival)
    await settle(id)
    expect(turns).toEqual([expect.objectContaining({ scheduledTriggerId: id })])
    expect(await standingAutomation({ triggerId: id, userId: OWNER, teamId: TEAM })).toMatchObject({
      trigger: { triggerType: 'place' },
    })
  })

  test("nobody but the owner's own app, in its team, starts it", async () => {
    const id = await create()
    const stranger = new ObjectId().toHexString()

    for (const caller of [{ userId: stranger }, { teamId: stranger }, { sessionId: null }])
      expect((await crossing(id, arrival, caller)).status).toBe(404)
    await agentTriggers().updateOne({ _id: new ObjectId(id) }, { $set: { triggerType: 'webhook' } })
    expect((await crossing(id, arrival)).status).toBe(404)
    expect(turns).toEqual([])
  })

  test('paused, or waiting for the other way, it does not start and the notice is final', async () => {
    const id = await create('leave')

    expect(await (await crossing(id, arrival)).json()).toEqual({
      started: false,
      reason: 'other_event',
    })
    await updateTrigger(id, owner, { enabled: false })
    expect(await (await crossing(id, { ...arrival, event: 'leave' })).json()).toEqual({
      started: false,
      reason: 'paused',
    })
    expect(turns).toEqual([])
  })

  test('an archived conversation pauses it, and the notice is final', async () => {
    const id = await create()

    archivedAt = new Date()
    expect(await (await crossing(id, arrival)).json()).toEqual({ started: false, reason: 'paused' })
    expect((await row(id)).enabled).toBe(false)
    expect(turns).toEqual([])
  })
})
