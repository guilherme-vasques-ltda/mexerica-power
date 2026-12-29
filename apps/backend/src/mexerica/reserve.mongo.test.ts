import { Queue } from 'bullmq'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { connectDb, closeDb } from '@/lib/db'
import { scheduledWithReserve } from './reserve'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const url = process.env.TEST_REDIS_URL

describe.skipIf(!process.env.TEST_MONGODB_URI || !url)('flexible scheduled reads', () => {
  const id = new ObjectId()
  let queue: Queue

  beforeAll(async () => {
    await connectDb()
    queue = new Queue('reserve-' + id.toHexString(), { connection: { url } })
  })
  afterAll(async () => {
    await agentTriggers().deleteOne({ _id: id })
    await queue.obliterate({ force: true })
    await queue.close()
    await closeDb()
  })
  test('duplicate arrivals make one delayed job and only one claim survives', async () => {
    const now = Date.now()
    const reset = new Date(now + 120000)
    const trigger = {
      _id: id,
      userId: 'test',
      triggerType: 'cron',
      cronExpression: '0 0 1 1 *',
      timeZone: 'UTC',
      enabled: true,
      configRevision: 1,
      reserve: { percent: 20, hours: 3 },
    } as AgentTrigger

    await agentTriggers().insertOne(trigger)
    const reading = { account: 'a', runtime: 'r', revision: 1 }
    const job = { id: 'run', opts: { prevMillis: now }, data: {} }
    const schedule = () =>
      scheduledWithReserve(trigger, job, queue, async () => ({ ...reading, reset }))

    expect(await Promise.all([schedule(), schedule()])).toEqual([null, null])
    const jobs = await queue.getDelayed()

    expect(jobs).toHaveLength(1)
    const after = await agentTriggers().findOneAndUpdate(
      { _id: id },
      { $set: { 'reserveWait.until': new Date(now - 1) } },
      { returnDocument: 'after' },
    )

    expect(after?.reserveWait?.fireId).toBe('run')
    const resume = () =>
      scheduledWithReserve(after!, jobs[0]!, queue, async () => ({
        ...reading,
        reset: 'ready' as const,
      }))
    const results = (await Promise.all([resume(), resume()])).filter(Boolean)

    expect(results).toHaveLength(1)
    expect(results[0]?.fireId).toBe('run')
    expect((await agentTriggers().findOne({ _id: id }))?.reserveWait).toBeUndefined()
  })
})
