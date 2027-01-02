// The cloud computer of a deleted Agent whose Tasks still work there.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages, getConversations } from '@/lib/agent/db'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { answerDecision, dismissDecision } from '@/lib/agent/decision-answer'
import { closeDb, connectDb, db } from '@/lib/db'

import { resolveByReply } from '../chat-connect-reply'
import { resolveOpenCardsFromChat } from '../decision-cards/chat-reply'
import { botDeletions } from '../bot-deletion/store'
import { cloudMachines } from '../box-drivers/machines'
import { mayRing } from '../silence/ring'
import { runtimeMoveUpdate } from '../conversation-move/move-update'

import { LIMITS, cloudBench } from './bench.fixture'
import { startCloudComputer } from './computer'
import { cloudDeviceId, plantCloudDevice } from './device'
import { tellEnding } from './ending-notice'
import { placeInCloud } from './place'
import { cloudWorkSpans } from './spans'
import { sweepCloudWork } from './sweep'

import type { AgentConversation } from '@/lib/agent/db'
import type { ArchiveActor } from '@/lib/agent/db/archive'
import type { BotDeletion } from '../bot-deletion/store'

const HOUR = 60

describe.skipIf(!process.env.TEST_MONGODB_URI)('a cloud computer left by a deleted Agent', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  let bench = cloudBench()
  let bot = ''
  let machineId = ''
  let tasks: string[] = []

  const sweep = () => sweepCloudWork(bench.deps)
  const state = () => bench.api.server.machineState(machineId)
  const archive = (sessionId: string, archived = true, source: ArchiveActor['source'] = 'user') =>
    setConversationArchived(sessionId, archived, { source, userId })
  const deleteBot = () =>
    botDeletions().insertOne({ _id: bot, teamId, userId, sessionIds: [bot] } as BotDeletion)
  const clear = async () => {
    await cloudMachines().deleteMany({})
    await cloudWorkSpans().deleteMany({})
    await agentDevices().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
    await botDeletions().deleteMany({ teamId })
  }

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await clear()
    bench = cloudBench()
    bench.limits.set(teamId, LIMITS)
    bot = randomUUID()
    tasks = [randomUUID(), randomUUID()]
    const owner = { workId: bot, teamId, userId }
    const { runtimeId } = await placeInCloud(owner, bench.deps)
    const start = await startCloudComputer(owner, bench.deps)

    if ('refused' in start) throw new Error(start.refused)
    expect(await start.done).toBe(true)
    machineId = (await bench.machines.findByWork(bot))!.machineId!
    await agentConversations().insertMany(
      tasks.map(
        (sessionId) =>
          ({
            sessionId,
            teamId,
            userId,
            runtimeId,
            title: sessionId,
            firstMessage: '',
            messageCount: 1,
            createdAt: new Date(),
            lastActiveAt: new Date(),
          }) as AgentConversation,
      ),
    )
  })
  afterAll(async () => {
    await clear()
    await closeDb()
  })

  test('stays for its two Tasks until the last is archived, and goes a day after saying so', async () => {
    await deleteBot()
    bench.pass(11)
    await sweep()
    // Nobody uses it now: asleep, with its disk.
    expect(state()).toBe('paused')
    await archive(tasks[0]!)
    bench.pass(48 * HOUR)
    await sweep()
    expect(state()).toBe('paused')
    expect(bench.kinds).not.toContain('left')

    await archive(tasks[1]!)
    await sweep()
    await sweep()
    expect(bench.kinds.filter((kind) => kind === 'left')).toHaveLength(1)
    expect(bench.told.at(-1)).toBe(tasks[1]!)
    bench.pass(23 * HOUR)
    await sweep()
    expect(state()).toBe('paused')
    bench.pass(2 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await cloudMachines().countDocuments()).toBe(0)
  })

  const moveAway = async (sessionId: string) => {
    const row = (await agentConversations().findOne({ sessionId }))!
    const { update } = runtimeMoveUpdate({
      latest: row,
      conversation: row,
      target: {
        id: localRuntimeId({ userId, deviceId: randomUUID(), provider: 'pi' }),
        label: 'Mac',
        provider: 'pi',
      },
      userId,
      provider: 'pi',
    })

    await agentConversations().updateOne({ sessionId }, update)
  }

  test('a Task moved to another computer left its files there, so its person is told the same', async () => {
    await deleteBot()
    for (const task of tasks) await moveAway(task)
    await sweep()
    bench.pass(48 * HOUR)
    await sweep()
    expect(bench.told).toEqual([])
    expect(bench.api.sandboxes.size).toBe(1)

    for (const task of tasks) await archive(task)
    // Archived, what it left on the old computer may be cleared at any time.
    await agentConversations().updateMany({ teamId }, { $set: { archiveHomePendingEpochs: [] } })
    await sweep()
    expect(bench.told).toHaveLength(1)
    bench.pass(23 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    bench.pass(2 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
  })

  test('the Agent’s own conversations, not yet erased, are no Task', async () => {
    await agentConversations().deleteMany({ sessionId: tasks[1]! })
    bot = tasks[0]!
    await cloudMachines().updateMany({}, { $set: { workId: bot } })
    await agentDevices().deleteMany({ userId })
    await plantCloudDevice({ workId: bot, teamId, userId }, bench.now())
    const deviceId = cloudDeviceId({ workId: bot, teamId, userId })

    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { runtimeId: localRuntimeId({ userId, deviceId, provider: 'pi' }) } },
    )
    await archive(bot)
    await deleteBot()
    await sweep()
    expect(bench.told).toEqual([])
    expect(bench.api.sandboxes.size).toBe(0)
  })

  test('the notice stays in the Task’s conversation, which stays archived', async () => {
    const [task] = tasks as [string]
    const told = { key: 'k', until: new Date(Date.now() + 60_000) }

    await archive(task)
    await tellEnding({
      kind: 'left',
      userId,
      teamId,
      sessionId: task,
      names: ['Planilha'],
      ...told,
    })
    const kept = await agentMessages().find({ sessionId: task }).toArray()

    expect(JSON.stringify(kept)).toContain('Planilha')
    expect((await agentConversations().findOne({ sessionId: task }))?.archivedAt).toBeDefined()
    expect(
      await tellEnding({
        kind: 'left',
        userId,
        teamId,
        sessionId: randomUUID(),
        names: ['x'],
        ...told,
      }).then(
        () => 'told',
        () => 'not told',
      ),
    ).toBe('not told')
  })

  describe('in the Inbox', () => {
    const actor = { id: userId, displayName: 'Ana' }
    const inbox = async (viewer = userId, team = teamId) =>
      (
        await getConversations(viewer, {
          teamId: team,
          scope: 'mine',
          archived: 'exclude',
          pendingDecision: true,
        })
      ).conversations.flatMap(({ sessionId, inputRequests = [] }) =>
        inputRequests.map((request) => ({ sessionId, request })),
      )
    const conversation = async (sessionId: string) =>
      (await agentConversations().findOne({ sessionId }))!

    const { provider } = config.mexericaCloudWork

    afterEach(() => {
      Object.assign(config.mexericaCloudWork, { provider })
    })
    beforeEach(async () => {
      Object.assign(config.mexericaCloudWork, { provider: {} })
      bench.deps.tellEnding = (task) =>
        tellEnding({ ...task, until: new Date(Date.now() + 24 * HOUR * 60_000) })
      await deleteBot()
      for (const task of tasks) await archive(task)
    })

    test('it waits there, silenced and with no phone, and leads to the archived Task', async () => {
      const silence = db().collection<{ _id: ObjectId; until: string }>(
        'mexerica_notice_silence_v1',
      )
      const _id = new ObjectId(userId)

      await silence.insertOne({ _id, until: new Date(Date.now() + 3_600_000).toISOString() })
      try {
        expect(await mayRing(userId, 'routine')).toBe(false)
        await sweep()
        await sweep()
        const cards = await inbox()

        expect(cards).toHaveLength(1)
        expect(tasks).toContain(cards[0]!.sessionId)
        expect(cards[0]!.request.options).toHaveLength(2)
        expect((await conversation(cards[0]!.sessionId)).archivedAt).toBeDefined()
        expect(await inbox(new ObjectId().toHexString())).toEqual([])
        expect(await inbox(userId, new ObjectId().toHexString())).toEqual([])
      } finally {
        await silence.deleteOne({ _id })
      }
    })

    test('a server with no provider lists no archived Task', async () => {
      await sweep()
      expect(await inbox()).toHaveLength(1)
      Object.assign(config.mexericaCloudWork, { provider: null })
      expect(await inbox()).toEqual([])
    })

    test('a try cut short is said once', async () => {
      const [task] = tasks as [string]
      const told = {
        kind: 'left' as const,
        userId,
        teamId,
        sessionId: task,
        names: ['x'],
        key: 'k',
        until: new Date(Date.now() + 60_000),
      }

      await tellEnding(told)
      await tellEnding(told)
      expect(await inbox()).toHaveLength(1)
      expect(await agentMessages().countDocuments({ sessionId: task })).toBe(1)
    })

    test('keeping it there brings the Task back, and the computer stays', async () => {
      await sweep()
      const [{ sessionId, request }] = (await inbox()) as [Awaited<ReturnType<typeof inbox>>[0]]

      await answerDecision({
        conversation: await conversation(sessionId),
        requestId: request.id,
        answer: { choices: [request.options![0]!] },
        actor,
        teamId,
      })
      expect((await conversation(sessionId)).archivedAt).toBeUndefined()
      expect(await inbox()).toEqual([])
      bench.pass(48 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(1)
    })

    test.each([
      ['answered', 2],
      ['by hand', 2],
      ['answered', 1],
    ])('a moved Task brought back, %s, %i moved, keeps it', async (how, count) => {
      for (const task of tasks) await archive(task, false)
      // The last archived is the one told about.
      for (const task of tasks.slice(-count)) {
        await moveAway(task)
      }
      await sweep()
      for (const task of tasks) {
        await archive(task)
        await Bun.sleep(5)
        await sweep()
      }
      await agentConversations().updateMany({ teamId }, { $set: { archiveHomePendingEpochs: [] } })
      const [{ sessionId, request }] = (await inbox()) as [Awaited<ReturnType<typeof inbox>>[0]]

      expect(sessionId).toBe(tasks.at(-1)!)
      if (how === 'by hand') await archive(sessionId, false)
      else
        await answerDecision({
          conversation: await conversation(sessionId),
          requestId: request.id,
          answer: { choices: [request.options![0]!] },
          actor,
          teamId,
        })
      await sweep()
      expect(await inbox()).toEqual([])
      bench.pass(48 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(1)
      await archive(sessionId)
      await sweep()
      expect(await inbox()).toHaveLength(1)
      bench.pass(25 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    })

    test('of two moved Tasks, the one not told about keeps it too', async () => {
      for (const task of tasks) {
        await archive(task, false)
        await moveAway(task)
      }
      await sweep()
      for (const task of tasks) await archive(task)
      await sweep()
      await agentConversations().updateMany({ teamId }, { $set: { archiveHomePendingEpochs: [] } })
      const [card] = await inbox()

      await archive(
        tasks.find((task) => task !== card!.sessionId)!,
        false,
      )
      await sweep()
      expect(await inbox()).toEqual([])
      bench.pass(48 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(1)
    })

    test('words written beside the answer that lets go keep it', async () => {
      await sweep()
      const [{ sessionId, request }] = (await inbox()) as [Awaited<ReturnType<typeof inbox>>[0]]

      await answerDecision({
        conversation: await conversation(sessionId),
        requestId: request.id,
        answer: { choices: [request.options![1]!], text: 'Espera' },
        actor,
        teamId,
      })
      expect((await conversation(sessionId)).archivedAt).toBeUndefined()
    })

    test('only its person answers it: no colleague, no message, no reply', async () => {
      await sweep()
      const [{ sessionId, request }] = (await inbox()) as [Awaited<ReturnType<typeof inbox>>[0]]
      const other = { id: new ObjectId().toHexString(), displayName: 'Bruno' }
      const args = {
        conversation: await conversation(sessionId),
        requestId: request.id,
        actor: other,
        teamId,
      }
      const code = (asked: Promise<unknown>) =>
        asked.then(
          () => 'accepted',
          (error: { code: string }) => error.code,
        )

      for (const choice of request.options!)
        expect(await code(answerDecision({ ...args, answer: { choices: [choice] } }))).toBe(
          'forbidden',
        )
      expect(await code(dismissDecision(args))).toBe('forbidden')
      expect(await resolveByReply(sessionId, userId, request.id, request.options![1])).toBe(false)
      await resolveOpenCardsFromChat(
        { sessionId, userId, teamId },
        { actorUserId: userId, messageId: 'm', acceptedAt: new Date(Date.now() + 1_000) },
      )
      expect(await inbox()).toHaveLength(1)
      expect((await conversation(sessionId)).archivedAt).toBeDefined()
    })

    test.each(['answered', 'dismissed'])('let go, %s, it goes on its day', async (how) => {
      await sweep()
      const [{ sessionId, request }] = (await inbox()) as [Awaited<ReturnType<typeof inbox>>[0]]
      const args = {
        conversation: await conversation(sessionId),
        requestId: request.id,
        actor,
        teamId,
      }

      await (how === 'dismissed'
        ? dismissDecision(args)
        : answerDecision({ ...args, answer: { choices: [request.options![1]!] } }))
      expect(await inbox()).toEqual([])
      bench.pass(23 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(1)
      bench.pass(2 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    })

    test('a Task brought back by hand takes the card with it', async () => {
      await sweep()
      await archive((await inbox())[0]!.sessionId, false)
      await sweep()
      expect(await inbox()).toEqual([])
    })
  })

  test('it is never given a day to go before its person was told', async () => {
    await deleteBot()
    for (const task of tasks) await archive(task)
    bench.deps.tellEnding = async () => {
      throw new Error('down')
    }
    await sweep()
    bench.pass(48 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('brought back and at work past the old day, it stays whatever the sweep fails to write', async () => {
    await deleteBot()
    for (const task of tasks) await archive(task)
    await sweep()
    bench.pass(25 * HOUR)
    await archive(tasks[0]!, false)
    bench.machines.clearExpiresAt = () => Promise.reject(new Error('unavailable'))
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('on at the end of that day, it goes once it is off', async () => {
    await deleteBot()
    for (const task of tasks) await archive(task)
    await sweep()
    bench.pass(23 * HOUR)
    // Its first use is counted as over, so the next start is a new one.
    await sweep()
    bench.pass(2 * HOUR)
    const start = await startCloudComputer({ workId: bot, teamId, userId }, bench.deps)

    expect('done' in start && (await start.done)).toBe(true)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    bench.pass(11)
    await sweep()
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
  })

  test('a Task brought back in that day keeps it', async () => {
    await deleteBot()
    for (const task of tasks) await archive(task)
    await sweep()
    await archive(tasks[0]!, false)
    bench.pass(25 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    // Archived again, they are told again.
    await archive(tasks[0]!)
    await sweep()
    expect(bench.told).toHaveLength(2)
  })

  test('a Task the server filed away by itself is not the person’s word', async () => {
    await deleteBot()
    await archive(tasks[0]!)
    await archive(tasks[1]!, true, 'auto_archive')
    await sweep()
    bench.pass(48 * HOUR)
    await sweep()
    expect(bench.told).toEqual([])
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('with no Task there, it goes with the Agent, and is asked again until it does', async () => {
    await agentConversations().deleteMany({ teamId })
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    await deleteBot()
    const { destroy } = bench.driver

    bench.driver.destroy = async () => {
      throw new Error('down')
    }
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    bench.driver.destroy = destroy
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
  })
})
