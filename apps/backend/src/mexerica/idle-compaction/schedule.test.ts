import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import { resolveRecurringNextRun } from './schedule'

const NOW = new Date('2026-12-19T02:00:00.000Z')
const daily = { _id: new ObjectId(), cronExpression: '0 1 * * *' }
const hourly = { _id: new ObjectId(), cronExpression: '3 * * * *' }
const loop = { _id: new ObjectId(), nextCheckAt: new Date('2026-12-19T02:02:00.000Z') }
let triggers: object[] = []
let activeLoop: object | null = null

useDb({
  db: () =>
    ({
      collection: (name: string) => ({
        find: () => ({ limit: () => ({ toArray: async () => triggers }) }),
        findOne: async () => (name === 'mexerica_loops' ? activeLoop : triggers[0]),
      }),
    }) as never,
})

test('the soonest automation of the conversation counts, not the first one found', async () => {
  triggers = [daily, hourly]
  activeLoop = null
  expect(await resolveRecurringNextRun('session', NOW)).toEqual({
    source: 'cron_trigger',
    sourceId: hourly._id.toHexString(),
    nextScheduledRunAt: new Date('2026-12-19T02:03:00.000Z'),
  })
})

test('a Loop due before every schedule is the next run', async () => {
  triggers = [daily, hourly]
  activeLoop = loop
  expect(await resolveRecurringNextRun('session', NOW)).toEqual({
    source: 'loop',
    sourceId: loop._id.toHexString(),
    nextScheduledRunAt: loop.nextCheckAt,
  })
})
