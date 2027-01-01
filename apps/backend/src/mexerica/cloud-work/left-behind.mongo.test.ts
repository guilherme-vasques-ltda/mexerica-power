// The cloud computer of a deleted Agent whose Tasks still work there.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { botDeletions } from '../bot-deletion/store'
import { cloudMachines } from '../box-drivers/machines'
import { runtimeMoveUpdate } from '../conversation-move/move-update'

import { LIMITS, cloudBench } from './bench.fixture'
import { startCloudComputer } from './computer'
import { tellEnding } from './deps'
import { cloudDeviceId, plantCloudDevice } from './device'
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
    expect(bench.told).toEqual([])

    await archive(tasks[1]!)
    await sweep()
    await sweep()
    expect(bench.told).toEqual([tasks[1]!])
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

    await archive(task)
    await tellEnding({ userId, teamId, sessionId: task, name: 'Planilha' })
    const kept = await agentMessages().find({ sessionId: task }).toArray()

    expect(JSON.stringify(kept)).toContain('Planilha')
    expect((await agentConversations().findOne({ sessionId: task }))?.archivedAt).toBeDefined()
    expect(
      await tellEnding({ userId, teamId, sessionId: randomUUID(), name: 'x' }).then(
        () => 'told',
        () => 'not told',
      ),
    ).toBe('not told')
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
