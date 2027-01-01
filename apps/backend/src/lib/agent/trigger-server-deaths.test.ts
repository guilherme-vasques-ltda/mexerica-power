// MEP-2656: two servers dying on the same job must not lose it. On a real BullMQ, whose default
// gives a job up at the second death whatever its attempts. Runs when TEST_REDIS_URL is set.
import { Queue, Worker } from 'bullmq'
import { afterAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { maxServerDeaths } from './trigger-scheduler-setup'

const url = process.env.TEST_REDIS_URL
const enabled = config.mexericaOwedWakes.enabled

afterAll(() => {
  config.mexericaOwedWakes.enabled = enabled
})

/** Whether a job ran to its end after `deaths` servers died on it. */
async function survives(deaths: number, maxStalledCount: number) {
  const { hostname, port, pathname } = new URL(url!)
  const connection = {
    host: hostname,
    port: Number(port || 6379),
    db: Number(pathname.slice(1) || 0),
    maxRetriesPerRequest: null,
  }
  const name = `mep-2656-deaths-${crypto.randomUUID()}`
  const queue = new Queue(name, { connection })
  const options = { connection, maxStalledCount, lockDuration: 300, stalledInterval: 300 }

  try {
    const job = await queue.add('run', {}, { attempts: 6 })

    for (let i = 0; i < deaths; i++) {
      let began = () => {}
      const taken = new Promise<void>((resolve) => {
        began = resolve
      })
      // A server that takes the job, stops renewing its lock and never ends it.
      const dead = new Worker(
        name,
        () => {
          began()

          return new Promise<void>(() => {})
        },
        { ...options, skipLockRenewal: true },
      )

      await taken
      await dead.close(true)
    }
    const alive = new Worker(name, () => Promise.resolve(), options)

    try {
      for (let i = 0; i < 100; i++) {
        const state = await job.getState()

        if (state === 'completed' || state === 'failed') return state
        await Bun.sleep(50)
      }

      return await job.getState()
    } finally {
      await alive.close()
    }
  } finally {
    await queue.obliterate({ force: true })
    await queue.close()
  }
}

describe.skipIf(!url)('a job whose servers die', () => {
  test('is run after two deaths, where the default gave it up', async () => {
    expect(maxServerDeaths()).toBe(5)
    expect(await survives(2, maxServerDeaths())).toBe('completed')
    config.mexericaOwedWakes.enabled = false
    expect(await survives(2, maxServerDeaths())).toBe('failed')
  }, 30_000)
})
