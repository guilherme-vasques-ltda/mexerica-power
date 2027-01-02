// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The cloud computer of a deleted Agent whose Tasks still work there.
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages, getConversations } from '@/lib/agent/db'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { answerDecision, dismissDecision } from '@/lib/agent/decision-answer'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { botDeletions } from '../bot-deletion/store'
import { cloudMachines } from '../box-drivers/machines'
import { resolveByReply } from '../chat-connect-reply'
import { runtimeMoveUpdate } from '../conversation-move/move-update'
import { recordAcceptedComposerSend } from '../decision-cards/chat-reply'
import { mayRing } from '../silence/ring'

import { LIMITS, cloudBench } from './bench.fixture'
import { startCloudComputer } from './computer'
import { cloudDeviceId, plantCloudDevice } from './device'
import { answerEnding } from './ending-answer'
import { tellEnding } from './ending-notice'
import { keepFiles, keptWork } from './kept'
import { placeInCloud } from './place'
import { cloudWorkSpans, lastSpans } from './spans'
import { sweepCloudWork } from './sweep'

import type { BotDeletion } from '../bot-deletion/store'
import type { AgentConversation } from '@/lib/agent/db'
import type { ArchiveActor } from '@/lib/agent/db/archive'

const HOUR = 60

describe.skipIf(!process.env.TEST_MONGODB_URI)('a cloud computer left by a deleted Agent', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  let bench = cloudBench()
  let bot = ''
  let machineId = ''
  let tasks: string[] = []
  const dir = join(tmpdir(), randomUUID())
  const { files } = config.mexericaCloudWork

  const sweep = () => sweepCloudWork(bench.deps)
  const state = () => bench.api.server.machineState(machineId)
  const archive = (sessionId: string, archived = true, source: ArchiveActor['source'] = 'user') =>
    setConversationArchived(sessionId, archived, { source, userId })
  const deleteBot = () =>
    botDeletions().insertOne({ _id: bot, teamId, userId, sessionIds: [bot] } as BotDeletion)
  const clear = async () => {
    await cloudMachines().deleteMany({})
    await keptWork().deleteMany({ teamId })
    await cloudWorkSpans().deleteMany({})
    await agentDevices().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
    await botDeletions().deleteMany({ teamId })
  }

  /** Asleep with its files kept, as the real commands do in the tests of what is delivered. */
  const saved = async () => {
    bench.pass(11)
    await sweep()
    const bytes = Buffer.from('files')
    const packed = { size: bytes.length, sha256: sha256Hex(bytes) }
    const row = (await bench.machines.findByWork(bot))!
    const { tried } = await lastSpans(row._id)

    await keepFiles({ workId: bot, teamId, userId }, packed, new Blob([bytes]).stream(), new Date())
    await bench.machines.clearTold(row._id)
    await bench.machines.setSaved(row._id, { span: tried!._id, sha256: packed.sha256 })
    bench.told.length = 0
    bench.kinds.length = 0
    await sweep()
  }

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await clear()
    Object.assign(config.mexericaCloudWork, { files: { dir } })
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
    Object.assign(config.mexericaCloudWork, { files })
    rmSync(dir, { recursive: true, force: true })
    await closeDb()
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

  test.each(['there', 'moved away'])(
    'its files kept, it stays for its two Tasks (%s) until the last is archived',
    async (where) => {
      await deleteBot()
      if (where === 'moved away') for (const task of tasks) await moveAway(task)
      await saved()
      await archive(tasks[0]!)
      bench.pass(48 * HOUR)
      await sweep()
      expect(state()).toBe('paused')
      await archive(tasks[1]!)
      // Archived, what it left on the old computer may be cleared at any time.
      await agentConversations().updateMany({ teamId }, { $set: { archiveHomePendingEpochs: [] } })
      await sweep()
      expect(bench.kinds).toEqual(['idle'])
      bench.pass(23 * HOUR)
      await sweep()
      expect(state()).toBe('paused')
      bench.pass(2 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
      expect(bench.told).toHaveLength(1)
      expect(await cloudMachines().countDocuments()).toBe(0)
      expect(await keptWork().countDocuments({ workId: bot, ready: true })).toBe(1)
    },
  )

  test.each(['answered', 'dismissed'])(
    'told, and %s: it goes, but only on its day',
    async (how) => {
      bench.deps.tellEnding = (task) =>
        tellEnding({ ...task, until: new Date(Date.now() + 24 * HOUR * 60_000) })
      await deleteBot()
      await saved()
      for (const task of tasks) await archive(task)
      await sweep()
      const held = (await agentConversations().findOne({
        'inputRequests.0': { $exists: true },
        teamId,
      }))!
      const [request] = held.inputRequests!

      await answerEnding(
        { sessionId: held.sessionId, userId },
        request!,
        how === 'answered' ? { choices: [request!.options![1]!] } : 'dismissed',
        userId,
        bench.deps,
      )
      bench.pass(23 * HOUR)
      await sweep()
      expect(state()).toBe('paused')
      bench.pass(2 * HOUR)
      await sweep()
      expect(bench.api.sandboxes.size).toBe(0)
    },
  )

  test('told as the last is archived, and one is brought back near its 14 days: it has a whole day again', async () => {
    await deleteBot()
    await saved()
    bench.pass(12.8 * 24 * HOUR)
    for (const task of tasks) await archive(task)
    await sweep()
    const first = (await bench.machines.findByWork(bot))!.notice!.tasks[0]!

    bench.pass(20 * HOUR)
    await archive(first, false)
    await sweep()
    bench.pass(20 * HOUR)
    await sweep()
    expect(bench.kinds).toEqual(['idle', 'idle'])
    expect(state()).toBe('paused')
  })

  test('its package is gone when its day comes: it stays, and its person is told', async () => {
    await deleteBot()
    await saved()
    rmSync(dir, { recursive: true })
    for (const task of tasks) await archive(task)
    await sweep()
    bench.pass(25 * HOUR)
    await sweep()
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    expect(bench.kinds).toEqual(['idle', 'unkept'])
  })

  test('the last is archived with it at work: it goes once it is off', async () => {
    await deleteBot()
    await saved()
    const start = await startCloudComputer({ workId: bot, teamId, userId }, bench.deps)

    expect('done' in start && (await start.done)).toBe(true)
    for (const task of tasks) await archive(task)
    await sweep()
    expect(state()).toBe('running')
    await saved()
    expect(bench.api.sandboxes.size).toBe(1)
    bench.pass(25 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(0)
  })

  test('told as the last is archived, and one is brought back: it stays, and the card goes', async () => {
    bench.deps.tellEnding = async (task) => {
      bench.kinds.push(task.kind)
      await tellEnding({ ...task, until: new Date(Date.now() + 24 * HOUR * 60_000) })
    }
    await deleteBot()
    await saved()
    for (const task of tasks) await archive(task)
    await sweep()
    const open = async () =>
      (await agentConversations().find({ teamId }).toArray()).flatMap(
        ({ sessionId, inputRequests = [] }) =>
          inputRequests.map((request) => ({ sessionId, request })),
      )
    const [{ sessionId, request }] = (await open()) as [Awaited<ReturnType<typeof open>>[0]]

    await archive(sessionId, false)
    bench.pass(25 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
    expect(await open()).toEqual([])

    // Kept from its card instead: the Task is brought back with it.
    await archive(sessionId)
    await sweep()
    const [{ request: again }] = (await open()) as [Awaited<ReturnType<typeof open>>[0]]

    expect(again.id).toBe(request.id)
    await answerEnding(
      { sessionId: (await open())[0]!.sessionId, userId },
      again,
      { choices: [again.options![0]!] },
      userId,
      bench.deps,
    )
    expect(state()).toBe('running')
    expect((await agentConversations().findOne({ sessionId }))?.archivedAt).toBeUndefined()
    await saved()
    bench.pass(48 * HOUR)
    await sweep()
    expect(bench.api.sandboxes.size).toBe(1)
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

    await archive(task)
    await tellEnding({
      kind: 'unkept',
      userId,
      teamId,
      sessionId: task,
      names: ['Planilha'],
      key: 'k',
    })
    const kept = await agentMessages().find({ sessionId: task }).toArray()

    expect(JSON.stringify(kept)).toContain('Planilha')
    expect((await agentConversations().findOne({ sessionId: task }))?.archivedAt).toBeDefined()
    expect(
      await tellEnding({
        kind: 'unkept',
        userId,
        teamId,
        sessionId: randomUUID(),
        names: ['x'],
        key: 'k',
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
      bench.deps.tellEnding = tellEnding
      await deleteBot()
      for (const task of tasks) await archive(task)
      // No store in this test: its files cannot be kept.
      bench.pass(11)
      await sweep()
      expect(state()).toBe('paused')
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
        kind: 'unkept' as const,
        userId,
        teamId,
        sessionId: task,
        names: ['x'],
        key: 'k',
      }

      await tellEnding(told)
      await tellEnding(told)
      expect(await inbox()).toHaveLength(1)
      expect(await agentMessages().countDocuments({ sessionId: task })).toBe(1)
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
      await recordAcceptedComposerSend(args.conversation, {
        actorUserId: userId,
        messageId: 'm',
        acceptedAt: new Date(Date.now() + 1_000),
      })
      expect(await inbox()).toHaveLength(1)
      expect((await conversation(sessionId)).archivedAt).toBeDefined()
    })

    test.each(['answered', 'dismissed'])('%s: only a yes to deleting lets it go', async (how) => {
      await sweep()
      const [{ sessionId, request }] = (await inbox()) as [Awaited<ReturnType<typeof inbox>>[0]]

      if (how === 'answered') {
        await answerEnding(
          { sessionId, userId },
          request,
          { choices: [request.options![1]!] },
          userId,
          bench.deps,
        )
        expect(bench.api.sandboxes.size).toBe(0)
      } else {
        await dismissDecision({
          conversation: await conversation(sessionId),
          requestId: request.id,
          actor,
          teamId,
        })
        bench.pass(40 * 24 * HOUR)
        await sweep()
        expect(bench.api.sandboxes.size).toBe(1)
      }
      expect(await inbox()).toHaveLength(how === 'answered' ? 0 : 1)
    })
  })

  test('a Task the server filed away by itself is not the person’s word', async () => {
    await deleteBot()
    await archive(tasks[0]!)
    await archive(tasks[1]!, true, 'auto_archive')
    await saved()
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
