// A cloud computer asleep with work that was not handed over: what its person is told, and when it goes.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { botDeletions } from '../bot-deletion/store'
import { cloudMachines } from '../box-drivers/machines'

import { LIMITS, cloudBench } from './bench.fixture'
import { startCloudComputer } from './computer'
import { cloudDeviceId } from './device'
import { answerEnding } from './ending-answer'
import { tellEnding } from './ending-notice'
import { placeInCloud } from './place'
import { cloudWorkSpans, openSpanOf } from './spans'
import { sweepCloudWork } from './sweep'

import type { AgentConversation } from '@/lib/agent/db'
import type { DecisionAnswer } from '@/lib/agent/decision-answer'

const DAY = 24 * 60

describe.skipIf(!process.env.TEST_MONGODB_URI)('cloud work that was not handed over', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  let bench = cloudBench()
  let owner = { workId: '', teamId, userId }
  let machineId = ''

  const sweep = () => sweepCloudWork(bench.deps)
  const state = () => bench.api.server.machineState(machineId)
  const clear = async () => {
    await cloudMachines().deleteMany({})
    await cloudWorkSpans().deleteMany({})
    await agentDevices().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
  }
  const start = async () => {
    const answer = await startCloudComputer(owner, bench.deps)

    if ('refused' in answer) throw new Error(answer.refused)
    expect(await answer.done).toBe(true)
  }
  const asleep = async () => {
    bench.pass(11)
    await sweep()
    expect(state()).toBe('paused')
  }
  /** Its work is done, and the store refuses its files. */
  const unkept = async () => {
    bench.delivered.add(cloudDeviceId(owner))
    await sweep()
    expect(state()).toBe('paused')
    await sweep()
  }
  const card = async () => {
    const row = await agentConversations().findOne({ sessionId: owner.workId })

    return row?.inputRequests?.find(({ status }) => status === 'open')
  }
  const answer = async (said: DecisionAnswer | 'dismissed', actor = userId) => {
    const request = await card()

    if (!request) throw new Error('no card')
    await answerEnding({ sessionId: owner.workId, userId }, request, said, actor, bench.deps)
  }
  const pick = async (option: 0 | 1, actor?: string) => {
    const choice = (await card())?.options?.[option]

    if (!choice) throw new Error('no option')
    await answer({ choices: [choice] }, actor)
  }
  const refusal = (answered: Promise<void>) =>
    answered.then(
      () => 'done',
      (error: unknown) => (error as { code?: string }).code,
    )

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await clear()
    bench = cloudBench()
    bench.limits.set(teamId, LIMITS)
    bench.deps.tellEnding = async (task) => {
      bench.kinds.push(task.kind)
      // The card closes by the real clock, not by the one moved here.
      await tellEnding({ ...task, until: new Date(Date.now() + DAY * 60_000) })
    }
    owner = { workId: randomUUID(), teamId, userId }
    const { runtimeId } = await placeInCloud(owner, bench.deps)

    await agentConversations().insertOne({
      sessionId: owner.workId,
      teamId,
      userId,
      runtimeId,
      title: 'Planilha',
      firstMessage: '',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as AgentConversation)
    await start()
    machineId = (await bench.machines.findByWork(owner.workId))!.machineId!
  })
  afterAll(async () => {
    await clear()
    await botDeletions().deleteMany({ teamId })
    await closeDb()
  })

  test('is told on day 13 and goes on day 14, leaving the Task its place', async () => {
    await asleep()
    bench.pass(12.5 * DAY)
    await sweep()
    expect(bench.kinds).toEqual([])
    bench.pass(0.5 * DAY)
    await sweep()
    await sweep()
    expect(bench.kinds).toEqual(['idle'])
    expect((await card())?.body).toContain('Planilha')
    bench.pass(DAY - 5)
    await sweep()
    expect(state()).toBe('paused')
    bench.pass(10)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await bench.machines.findByWork(owner.workId)).toBeNull()
    expect(await agentDevices().countDocuments({ deviceId: cloudDeviceId(owner) })).toBe(1)
    await start()
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('kept by its person, it is turned on and its 14 days start over', async () => {
    await asleep()
    bench.pass(13 * DAY)
    await sweep()
    await pick(0)
    expect(state()).toBe('running')
    expect(await card()).toBeUndefined()
    await sweep()
    await asleep()
    bench.pass(12.5 * DAY)
    await sweep()
    expect(state()).toBe('paused')
    expect(bench.kinds).toEqual(['idle'])
    bench.pass(0.5 * DAY)
    await sweep()
    expect(bench.kinds).toEqual(['idle', 'idle'])
  })

  test('used again, it stays, and the card goes', async () => {
    await asleep()
    bench.pass(13 * DAY)
    await sweep()
    await start()
    await sweep()
    expect(await card()).toBeUndefined()
    await asleep()
    bench.pass(2 * DAY)
    await sweep()
    expect(state()).toBe('paused')
  })

  test('a server away on day 13 still gives a whole day', async () => {
    await asleep()
    bench.pass(20 * DAY)
    await sweep()
    expect(state()).toBe('paused')
    expect(bench.kinds).toEqual(['idle'])
    bench.pass(DAY - 5)
    await sweep()
    expect(state()).toBe('paused')
  })

  test('nothing goes while its person could not be told', async () => {
    bench.deps.tellEnding = () => Promise.reject(new Error('not kept'))
    await asleep()
    bench.pass(20 * DAY)
    await sweep()
    bench.pass(20 * DAY)
    await sweep()
    expect(state()).toBe('paused')
  })

  test('files that could not be kept are said once, and trying again turns it on', async () => {
    await unkept()
    await sweep()
    expect(bench.kinds).toEqual(['unkept'])
    expect((await card())?.options).toHaveLength(2)
    await pick(0)
    expect(state()).toBe('running')
    // Refused again: said again.
    await sweep()
    await sweep()
    expect(bench.kinds).toEqual(['unkept', 'unkept'])
  })

  test('only its owner deletes it without keeping the files, and only by saying so', async () => {
    await unkept()
    expect(await refusal(pick(1, 'other'))).toBe('forbidden')
    expect(state()).toBe('paused')
    await answer('dismissed')
    expect(state()).toBe('paused')
    expect(await card()).toBeUndefined()

    await start()
    await unkept()
    await pick(1)
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await agentDevices().countDocuments({ deviceId: cloudDeviceId(owner) })).toBe(1)
  })

  test('a card answered late deletes nothing of a computer at work', async () => {
    await unkept()
    await start()
    expect(await refusal(pick(1))).toBe('decision_already_answered')
    expect(state()).toBe('running')
  })

  test('without hours it is not turned on, and the card stays', async () => {
    await unkept()
    bench.limits.set(teamId, { ...LIMITS, teamSeconds: 0 })
    expect(await refusal(pick(0))).toBe('box_unavailable')
    expect(await card()).toBeDefined()
    const row = await bench.machines.findByWork(owner.workId)

    expect(await openSpanOf(row!._id)).toBeNull()
  })
})
