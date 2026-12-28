// The server's own scheduler worker on a real BullMQ and MongoDB: what waits while automations run.
import { Queue } from 'bullmq'
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'
import { registerBerga } from '@/mexerica/berga/routes'

import { enqueueReport } from './task-report-queue'
import { agentTriggers } from './trigger-db'
import { initTriggerScheduler, shutdownTriggerScheduler } from './trigger-scheduler'
import * as setup from './trigger-scheduler-setup'

import type { AgentTrigger } from './trigger-db'

const redisUrl = process.env.TEST_REDIS_URL
const TURN_MS = 3000
const userId = new ObjectId().toHexString()

let running = 0
let endTurns = () => {}
let turnsEnded = Promise.resolve()

useRedis({ redisEnabled: () => true })
useTriggerExecutor({
  // An agent turn: it holds its job until it ends.
  executeTrigger: async () => {
    running += 1
    await Promise.race([Bun.sleep(TURN_MS), turnsEnded])
    running -= 1
  },
})

async function until(done: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 400 && !(await done()); i++) await Bun.sleep(25)
}

describe.skipIf(!process.env.TEST_MONGODB_URI || !redisUrl)('the scheduler worker', () => {
  const connection = { url: redisUrl, maxRetriesPerRequest: null }
  let queue: Queue

  /** Automations that come due together, each a real cron Trigger. */
  async function fire(count: number) {
    const triggers = Array.from({ length: count }, () => ({
      _id: new ObjectId(),
      userId,
      triggerType: 'cron',
      enabled: true,
    }))

    await agentTriggers().insertMany(triggers as unknown as AgentTrigger[])
    await queue.addBulk(
      triggers.map(({ _id }) => ({ name: 'trigger', data: { triggerId: _id.toString() } })),
    )
  }

  beforeAll(async () => {
    registerBerga()
    await connectDb()
    spyOn(setup, 'buildBullMQConnection').mockReturnValue(connection as never)
    queue = new Queue(setup.AGENT_TRIGGER_QUEUE, { connection })
    await queue.obliterate({ force: true })
    await initTriggerScheduler()
  })

  beforeEach(() => {
    turnsEnded = new Promise((resolve) => {
      endTurns = resolve
    })
  })

  afterAll(async () => {
    endTurns()
    await shutdownTriggerScheduler()
    await queue.obliterate({ force: true })
    await queue.close()
    await agentTriggers().deleteMany({ userId })
    await closeDb()
  })

  test('a Task report starts at once while three automations run', async () => {
    const reportId = new ObjectId().toHexString()
    const report = () => queue.getJob(`task-report-${reportId}`)

    await fire(3)
    await until(() => running === 3)
    expect(running).toBe(3)
    await enqueueReport(queue, reportId)
    await until(async () => (await (await report())?.getState()) === 'completed')
    const { processedOn, timestamp } = (await report())!

    expect(processedOn! - timestamp).toBeLessThan(1000)
    expect(running).toBe(3)
    endTurns()
    await until(() => running === 0)
  }, 20_000)

  test('no more than ten automations run together', async () => {
    await fire(12)
    await until(() => running === 10)
    await Bun.sleep(300)
    expect(running).toBe(10)
    endTurns()
    await until(async () => running === 0 && (await queue.getWaitingCount()) === 0)
  }, 20_000)
})
