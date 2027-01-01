// A cloud computer asleep with work that was not handed over: what its person is told, and when it goes.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { botDeletions } from '../bot-deletion/store'
import { cloudMachines } from '../box-drivers/machines'

import { LIMITS, cloudBench } from './bench.fixture'
import { startCloudComputer } from './computer'
import { cloudDeviceId } from './device'
import { answerEnding } from './ending-answer'
import { tellEnding } from './ending-notice'
import { placeInCloud, wakeCloudComputer } from './place'
import { cloudWorkSpans, openSpanOf, openSpans } from './spans'
import { sweepCloudWork } from './sweep'

import type { AgentConversation } from '@/lib/agent/db'
import type { DecisionAnswer } from '@/lib/agent/decision-answer'
import type { BotDeletion } from '../bot-deletion/store'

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
    await botDeletions().deleteMany({ teamId })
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

  const told = async () => {
    await asleep()
    bench.pass(13 * DAY)
    await sweep()
    expect(bench.kinds).toEqual(['idle'])
  }
  /** It is asleep with its files, and its person is told again before it goes. */
  const toldAgain = async () => {
    await sweep()
    expect(bench.api.sandboxes.has(machineId)).toBe(true)
    bench.pass(DAY - 5)
    await sweep()
    expect(bench.api.sandboxes.has(machineId)).toBe(true)
  }

  test.each(['kept', 'sent a message'])(
    'on again after the notice (%s), it outlives the old day though the server was away',
    async (how) => {
      await told()
      bench.pass(DAY - 20)
      await (how === 'kept' ? pick(0) : start())
      bench.pass(40)
      bench.providerStops(machineId)
      await toldAgain()
      bench.pass(11 * DAY)
      await sweep()
      expect(bench.kinds).toEqual(['idle'])
      bench.pass(1.5 * DAY)
      await sweep()
      expect(bench.kinds).toEqual(['idle', 'idle'])
    },
  )

  test('kept, but the provider does not start it: the card stays, and a whole day is given', async () => {
    await told()
    bench.pass(DAY - 20)
    const resume = bench.driver.resume

    bench.driver.resume = () => Promise.reject(new Error('unavailable'))
    expect(await refusal(pick(0))).toBe('box_unavailable')
    bench.driver.resume = resume
    expect(await card()).toBeDefined()
    bench.pass(30)
    await toldAgain()
    expect(bench.kinds).toEqual(['idle', 'idle'])
    bench.pass(10)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
  })

  test('at work past the old day, it stays whatever the sweep fails to write', async () => {
    await told()
    bench.pass(DAY - 1)
    await start()
    bench.pass(2)
    bench.working.add(cloudDeviceId(owner))
    bench.machines.clearTold = () => Promise.reject(new Error('unavailable'))
    await sweep()
    expect(state()).toBe('running')
  })

  test('while another server holds it, it is left to that one, and the Task keeps its place', async () => {
    await told()
    bench.pass(DAY + 5)
    const row = (await bench.machines.findByWork(owner.workId))!

    expect(await bench.machines.claimDelivery(row._id)).not.toBeNull()
    await sweep()
    expect(state()).toBe('paused')
    expect(await agentDevices().countDocuments({ deviceId: cloudDeviceId(owner) })).toBe(1)
  })

  test('turned on as its disk begins to go, it either stays or is never said to be on', async () => {
    await told()
    bench.pass(DAY + 5)
    const { claimDelivery, markDelivered } = bench.machines
    const device = { userId, deviceId: cloudDeviceId(owner), cloudWork: owner }

    // Before the claim: it is on, and stays.
    bench.machines.claimDelivery = async (...args) => {
      await start()

      return claimDelivery(...args)
    }
    await sweep()
    expect(state()).toBe('running')
    bench.machines.claimDelivery = claimDelivery
    await sweep()
    await asleep()
    bench.pass(13 * DAY)
    await sweep()
    bench.pass(DAY + 5)

    // After it was looked at: the start is refused, and a message waits for the next machine.
    bench.machines.markDelivered = async (...args) => {
      expect(await startCloudComputer(owner, bench.deps)).toEqual({ refused: 'busy' })
      expect(await wakeCloudComputer(device, bench.deps, bench.now())).toBe(true)

      return markDelivered(...args)
    }
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await openSpans()).toEqual([])
    await start()
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test.each(['its sessions cannot be ended', 'the provider does not answer'])(
    'deleted without keeping, but %s: it is never stuck',
    async (why) => {
      await unkept()
      const { endSessions } = bench.deps
      const device = { userId, deviceId: cloudDeviceId(owner), cloudWork: owner }

      if (why.startsWith('its')) {
        bench.deps.endSessions = () => Promise.reject(new Error('unavailable'))
        expect(await refusal(pick(1))).not.toBe('done')
        bench.deps.endSessions = endSessions
        // Nothing began to go: it can still be kept.
        expect(state()).toBe('paused')
        await pick(0)
        expect(state()).toBe('running')

        return
      }
      for (let tries = 0; tries < 5; tries += 1) bench.api.fail('DELETE', 503, 'unavailable')
      expect(await refusal(pick(1))).not.toBe('done')
      expect(await wakeCloudComputer(device, bench.deps, bench.now())).toBe(true)
      for (let tries = 0; tries < 5; tries += 1) await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
      expect(await agentDevices().countDocuments({ deviceId: cloudDeviceId(owner) })).toBe(1)
      await start()
      expect(bench.api.sandboxes.size).toBe(1)
    },
  )

  describe('of a deleted Agent, with Tasks open there', () => {
    let tasks: string[] = []
    const openCards = async () => {
      const rows = await agentConversations().find({ teamId }).toArray()

      return rows.flatMap(({ sessionId, inputRequests = [] }) =>
        inputRequests
          .filter(({ status }) => status === 'open')
          .map((request) => ({ sessionId, request })),
      )
    }
    const choose = async (option: 0 | 1) => {
      const [{ sessionId, request }] = (await openCards()) as [
        Awaited<ReturnType<typeof openCards>>[0],
      ]

      await answerEnding(
        { sessionId, userId },
        request,
        { choices: [request.options![option]!] },
        userId,
        bench.deps,
      )
    }
    const archive = (sessionId: string, archived = true) =>
      setConversationArchived(sessionId, archived, { source: 'user', userId })
    const deleteBot = () =>
      botDeletions().insertOne({
        _id: owner.workId,
        teamId,
        userId,
        sessionIds: [owner.workId],
      } as BotDeletion)

    beforeEach(async () => {
      const bot = await agentConversations().findOne({ sessionId: owner.workId })

      tasks = [randomUUID(), randomUUID()]
      for (const sessionId of tasks) {
        const { _id, ...rest } = bot!

        await agentConversations().insertOne({ ...rest, sessionId, title: sessionId })
      }
    })

    test('one of them is told on day 13, and it goes on day 14', async () => {
      await asleep()
      await deleteBot()
      bench.pass(13 * DAY)
      await sweep()
      await sweep()
      expect(bench.kinds).toEqual(['idle'])
      expect(await openCards()).toHaveLength(1)
      expect(tasks).toContain((await openCards())[0]!.sessionId)
      bench.pass(DAY - 5)
      await sweep()
      expect(state()).toBe('paused')
      bench.pass(10)
      await sweep()
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    })

    test('kept from that Task, it is on again and its days count anew', async () => {
      await asleep()
      await deleteBot()
      bench.pass(13 * DAY)
      await sweep()
      await choose(0)
      expect(state()).toBe('running')
      await asleep()
      expect(await openCards()).toEqual([])
      bench.pass(12 * DAY)
      await sweep()
      expect(state()).toBe('paused')
      expect(bench.kinds).toEqual(['idle'])
    })

    test('told before its Agent was deleted, they are told again with a day to answer', async () => {
      await asleep()
      bench.pass(13 * DAY)
      await sweep()
      await deleteBot()
      bench.pass(DAY + 5)
      await sweep()
      expect(state()).toBe('paused')
      expect(bench.kinds).toEqual(['idle', 'idle'])
      bench.pass(DAY - 5)
      await sweep()
      expect(state()).toBe('paused')
      bench.pass(10)
      await sweep()
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    })

    test('the Task told is archived: the other is told, and only its card is open', async () => {
      await asleep()
      await deleteBot()
      bench.pass(13 * DAY)
      await sweep()
      const first = (await openCards())[0]!.sessionId

      await archive(first)
      await sweep()
      expect(bench.kinds).toEqual(['idle', 'idle'])
      expect((await openCards()).map(({ sessionId }) => sessionId)).toEqual(
        tasks.filter((task) => task !== first),
      )
    })

    test('all archived after the notice, then one brought back: it has a whole day again', async () => {
      await asleep()
      await deleteBot()
      bench.pass(13 * DAY)
      await sweep()
      for (const task of tasks) await archive(task)
      await sweep()
      expect(bench.kinds).toEqual(['idle', 'left'])
      expect(await openCards()).toHaveLength(1)
      bench.pass(DAY - 5)
      await archive(tasks[0]!, false)
      await sweep()
      await sweep()
      expect(state()).toBe('paused')
      expect(bench.kinds).toEqual(['idle', 'left', 'idle'])
      expect((await openCards()).map(({ sessionId }) => sessionId)).toEqual([tasks[0]!])
    })

    test('the card names every Task there, and one that came later is asked about first', async () => {
      await deleteBot()
      await unkept()
      const body = (await openCards())[0]!.request.body

      for (const task of tasks) expect(body).toContain(task)
      const { _id, inputRequests, ...rest } = (await agentConversations().findOne({
        sessionId: tasks[0]!,
      }))!
      const later = randomUUID()

      await agentConversations().insertOne({ ...rest, sessionId: later, title: later })
      expect(await refusal(choose(1))).toBe('decision_already_answered')
      expect(bench.api.sandboxes.size).toBe(1)
      await sweep()
      const cards = await openCards()

      expect(cards).toHaveLength(1)
      expect(cards[0]!.request.body).toContain(later)
      await choose(1)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    })

    test('a Task that came after the 14-day notice is told of it before anything goes', async () => {
      await asleep()
      await deleteBot()
      bench.pass(13 * DAY)
      await sweep()
      const { _id, inputRequests, ...rest } = (await agentConversations().findOne({
        sessionId: tasks[0]!,
      }))!

      await agentConversations().insertOne({ ...rest, sessionId: randomUUID(), title: 'Nova' })
      bench.pass(DAY + 5)
      await sweep()
      expect(state()).toBe('paused')
      const { body } = (await openCards())[0]!.request

      expect(body).toContain('Nova')
      // The provider may have taken it by now, so no day is promised.
      expect(body).not.toContain('24 hours')
    })

    test.each(['someone else', 'a Task that was not told'])(
      'the card of %s lets nothing go',
      async (who) => {
        await deleteBot()
        await unkept()
        const [{ sessionId, request }] = (await openCards()) as [
          Awaited<ReturnType<typeof openCards>>[0],
        ]
        const other = new ObjectId().toHexString()
        const from =
          who === 'someone else'
            ? { sessionId, userId: other }
            : { sessionId: tasks.find((task) => task !== sessionId)!, userId }

        for (const option of request.options!)
          expect(
            await refusal(
              answerEnding(from, request, { choices: [option] }, from.userId, bench.deps),
            ),
          ).toBe('decision_already_answered')
        expect(state()).toBe('paused')
        expect(bench.api.sandboxes.size).toBe(1)
      },
    )

    test('files that could not be kept are said there at once, and can be let go', async () => {
      await deleteBot()
      await unkept()
      expect(bench.kinds).toEqual(['unkept'])
      await sweep()
      expect(bench.kinds).toEqual(['unkept'])
      await choose(1)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    })
  })

  test('a card about files never kept deletes nothing made since', async () => {
    await unkept()
    const request = (await card())!

    bench.delivered.clear()
    bench.pass(1)
    await start()
    await asleep()
    await agentConversations().updateOne(
      { sessionId: owner.workId, 'inputRequests.id': request.id },
      { $set: { 'inputRequests.$.status': 'open' } },
    )
    expect(
      await refusal(
        answerEnding(
          { sessionId: owner.workId, userId },
          request,
          { choices: [request.options![1]!] },
          userId,
          bench.deps,
        ),
      ),
    ).toBe('decision_already_answered')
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
