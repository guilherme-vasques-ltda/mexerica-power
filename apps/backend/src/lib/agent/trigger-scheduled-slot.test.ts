// MEP-781: a fire keeps the slot its scheduler timed it for, however late a worker takes it.
import { Queue, Worker } from 'bullmq'
import { describe, expect, test } from 'bun:test'

import { spreadWithinMinute } from '@/lib/cron'

import { latestOccurrenceAtOrBefore, scheduledFireOf, scheduledSlot } from './trigger-run-anomalies'

import type { Job } from 'bullmq'

describe('the slot of a scheduled fire', () => {
  test('is the cron minute the scheduler spread it inside, in any time zone', () => {
    const cron = '30 9 * * 1-5'

    for (const timeZone of ['UTC', 'America/Sao_Paulo', 'Asia/Kolkata']) {
      const due = latestOccurrenceAtOrBefore(cron, timeZone, new Date('2026-12-14T23:00:00Z'))!

      // spreadWithinMinute adds 0–50 seconds: every one of them reads back as the sweep's slot.
      for (const second of [0, 7, 50])
        expect(scheduledSlot(due.getTime() + second * 1000 + 999)).toEqual(due)
    }
    expect(spreadWithinMinute('t', cron)).toMatch(/^\d{1,2} 30 9 \* \* 1-5$/)
  })
})

const url = process.env.TEST_REDIS_URL

describe.skipIf(!url)('a scheduler job on a real BullMQ', () => {
  test('a job a worker takes late still says when it was timed', async () => {
    const name = `mep-781-slot-${String(Date.now())}`
    const { hostname, port, pathname } = new URL(url!)
    const connection = {
      host: hostname,
      port: Number(port || 6379),
      db: Number(pathname.slice(1) || 0),
      maxRetriesPerRequest: null,
    }
    const queue = new Queue(name, { connection })
    let worker: Worker | undefined

    try {
      await queue.upsertJobScheduler('trigger:slot', { pattern: '* * * * * *' }, { name: 'run' })
      // No worker yet: the timed job waits, as it does behind a busy or restarting worker.
      await new Promise((resolve) => setTimeout(resolve, 2500))
      const taken = new Promise<{ job: Job; at: number }>((resolve) => {
        worker = new Worker(name, async (job) => resolve({ job, at: Date.now() }), {
          connection,
        })
      })
      const { job, at } = await taken
      const { prevMillis } = job.opts

      expect(typeof prevMillis).toBe('number')
      expect(prevMillis! % 1000).toBe(0)
      expect(at - prevMillis!).toBeGreaterThan(1500)
      // What the worker hands executeTrigger: the job's own id and its timed slot.
      expect(scheduledFireOf(job)).toEqual({
        runKind: 'scheduled',
        fireId: job.id!,
        scheduledFor: scheduledSlot(prevMillis!),
      })
    } finally {
      await worker?.close()
      await queue.removeJobScheduler('trigger:slot')
      await queue.obliterate({ force: true })
      await queue.close()
    }
  }, 15_000)
})
