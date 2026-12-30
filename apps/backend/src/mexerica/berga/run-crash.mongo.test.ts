// A Task's run that crashes, against a real MongoDB (MEP-715): its step reads
// failed at once, comes back when the Task runs again, and the request only
// ends at its deadline. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useIdentity } from '@/lib/test/doubles/identity'

import { advance } from './dispatch-run'
import { bergaRequests, setupBergaDispatch } from './dispatch-store'
import { markRunCrashed, resumeCrashedStep } from './run-crash'

import type { BergaRequestDoc } from './dispatch-store'

const id = () => new ObjectId().toHexString()
const USER = id()
const TEAM = id()
const BOT = id()
const TASK = id()
let runStartedAt: string | null = null

useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' } as never) })
useAgentRunStore({
  getActiveAgentRunForSession: () =>
    Promise.resolve(
      runStartedAt
        ? { streamId: 'run', startedAt: runStartedAt, actorUserId: USER, runtimeOwned: false }
        : null,
    ),
  getActiveAgentRunsForSessions: (rows: unknown[]) => Promise.resolve(rows.map(() => null)),
})

function request(extra: Partial<BergaRequestDoc> = {}): BergaRequestDoc {
  const now = new Date()

  return {
    _id: id(),
    userId: USER,
    teamId: TEAM,
    originSessionId: id(),
    turnKey: id(),
    stepsHash: id(),
    locale: 'pt-BR',
    title: 'Pedido',
    status: 'running',
    steps: [
      {
        index: 0,
        key: id(),
        botId: BOT,
        sessionId: TASK,
        title: 'Etapa',
        prompt: 'Faça',
        dependsOn: [],
        status: 'running',
        startedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
    deadlineAt: new Date(now.getTime() + 60 * 60_000),
    ...extra,
  }
}

const read = async (_id: string) => (await bergaRequests().findOne({ _id }))!
const task = { userId: USER, teamId: TEAM, sessionId: TASK }

describe.skipIf(!process.env.TEST_MONGODB_URI)('Berga step whose run crashed', () => {
  beforeAll(async () => {
    await connectDb()
    await setupBergaDispatch()
  })

  afterAll(async () => {
    await bergaRequests().deleteMany({ userId: USER })
    await db().collection('agent_conversations').deleteMany({ userId: USER })
    await closeDb()
  })

  beforeEach(async () => {
    runStartedAt = null
    await bergaRequests().deleteMany({ userId: USER })
    await db().collection('agent_conversations').deleteMany({ userId: USER })
    await agentConversations().insertOne({
      sessionId: TASK,
      userId: USER,
      teamId: TEAM,
      parentSessionId: BOT,
      title: 'Tarefa',
      firstMessage: '',
      messageCount: 2,
      createdAt: new Date(),
      lastActiveAt: new Date(Date.now() - 60 * 60_000),
    } as never)
  })

  test('the step reads Falhou at once, and the request stays open', async () => {
    const doc = request()

    await bergaRequests().insertOne(doc)
    expect(await markRunCrashed(task, 'error')).toBe(true)
    const after = await read(doc._id)

    expect(after.status).toBe('running')
    expect(after.steps[0]).toMatchObject({ status: 'failed', reasonCode: 'run_crashed' })
    expect(after.steps[0]?.reason).toMatch(/^Falhou/)
  })

  test('a quiet Task long past the stall limit stays failed and resumable', async () => {
    const doc = request()

    await bergaRequests().insertOne(doc)
    await markRunCrashed(task, 'error', undefined, new Date(Date.now() - 30 * 60_000))
    await advance(doc._id)
    const after = await read(doc._id)

    expect(after.status).toBe('running')
    expect(after.steps[0]).toMatchObject({ status: 'failed', reasonCode: 'run_crashed' })
  })

  test('the Task running again puts the step back in progress', async () => {
    const doc = request()
    const crashedAt = new Date(Date.now() - 2000)

    await bergaRequests().insertOne(doc)
    await markRunCrashed(task, 'error', undefined, crashedAt)
    runStartedAt = String(crashedAt.getTime() + 1000)
    await advance(doc._id)
    const after = await read(doc._id)

    expect(after.steps[0]?.status).toBe('running')
    expect(after.steps[0]?.reasonCode).toBeUndefined()
    expect(after.steps[0]?.reason).toBeUndefined()
  })

  test('a waiting report only applies after a newer run resumes the failed step', async () => {
    const doc = request()
    const crashedAt = new Date(Date.now() - 2000)
    const at = new Date(Date.now() - 100)
    const report = { id: id(), status: 'waiting' as const, summary: 'Needs an answer.', at }

    await bergaRequests().insertOne(doc)
    await markRunCrashed(task, 'error', undefined, crashedAt)
    await agentConversations().updateOne({ sessionId: TASK }, { $set: { taskReport: report } })
    await advance(doc._id)
    expect((await read(doc._id)).steps[0]).toMatchObject({
      status: 'failed',
      reasonCode: 'run_crashed',
    })

    runStartedAt = String(crashedAt.getTime() + 1000)
    await advance(doc._id)
    const after = await read(doc._id)

    expect(after.status).toBe('running')
    expect(after.steps[0]).toMatchObject({ status: 'waiting', reportId: report.id })
    expect(after.steps[0]?.reasonCode).toBeUndefined()
  })

  test('does not clear a newer crash or a crash whose request was paused or stopped', async () => {
    const doc = request()
    const crashedAt = new Date(Date.now() - 2000)

    await bergaRequests().insertOne(doc)
    await markRunCrashed(task, 'error', undefined, crashedAt)
    const before = await read(doc._id)
    const step = before.steps[0]!

    for (const field of ['pausedAt', 'stopRequestedAt', 'steps.0.crashedAt']) {
      await bergaRequests().updateOne({ _id: doc._id }, { $set: { [field]: new Date() } })
      expect(await resumeCrashedStep(before, step)).toBe(false)
      expect((await read(doc._id)).steps[0]).toMatchObject({
        sessionId: TASK,
        status: 'failed',
        reasonCode: 'run_crashed',
      })
      if (field !== 'steps.0.crashedAt')
        await bergaRequests().updateOne({ _id: doc._id }, { $unset: { [field]: '' } })
    }
  })

  test('a cancel, a paused request or a stop is never a crash', async () => {
    const plain = request()
    const paused = request({ pausedAt: new Date() })
    const stopping = request({ stopRequestedAt: new Date() })

    for (const doc of [plain, paused, stopping]) {
      await bergaRequests().deleteMany({ userId: USER })
      await bergaRequests().insertOne(doc)
      expect(await markRunCrashed(task, doc === plain ? 'cancelled' : 'error')).toBe(false)
      expect((await read(doc._id)).steps[0]?.status).toBe('running')
    }
  })

  test('at the deadline a crashed step ends as failed and the request finishes', async () => {
    const doc = request({ deadlineAt: new Date(Date.now() - 1_000) })

    await bergaRequests().insertOne(doc)
    await markRunCrashed(task, 'error')
    await advance(doc._id)
    const after = await read(doc._id)

    expect(after.steps[0]).toMatchObject({ status: 'failed' })
    expect(after.steps[0]?.reasonCode).toBeUndefined()
    expect(after.status).toBe('failed')
  })
})
