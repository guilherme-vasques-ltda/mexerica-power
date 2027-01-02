import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { boxConnected, setupSleepReviewIndexes, sleepReviews, sleepSavings } from './store'

import type { SleepReview } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)('sleep review savings', () => {
  const teamId = randomUUID()
  const deviceId = randomUUID()

  beforeAll(async () => {
    await connectDb()
    await setupSleepReviewIndexes()
  })
  afterAll(async () => {
    await sleepReviews().deleteMany({ teamId })
    await closeDb()
  })

  test('overlapping reviews count once and a wake ends the saving', async () => {
    const start = Date.now()
    const at = (minutes: number) => new Date(start + minutes * 60_000)
    const row = (minute: number, override: Partial<SleepReview> = {}): SleepReview => ({
      _id: randomUUID(),
      teamId,
      deviceId,
      at: at(minute),
      savedUntil: at(minute + 10),
      state: 'done',
      ownerId: 'owner',
      botId: 'agent',
      sessionId: 'work',
      resourceKey: 'pull',
      ...override,
    })

    await sleepReviews().insertMany([
      row(0),
      row(4),
      row(5, { deviceId: 'another-box' }),
      row(6, { deviceId: 'always-on', savedUntil: undefined }),
      row(7, { state: 'woke', reason: 'run', savedUntil: undefined }),
      row(8),
      row(2, { teamId: 'another-team', deviceId: 'third-box' }),
    ])

    await boxConnected(deviceId, at(7))
    expect(await sleepSavings(teamId, at(0), at(20))).toEqual({
      reviews: 5,
      woke: { run: 1 },
      savedMinutes: 27,
      withoutEstimate: 1,
    })
    expect(await sleepSavings(teamId, at(2), at(6))).toEqual({
      reviews: 2,
      woke: {},
      savedMinutes: 5,
      withoutEstimate: 0,
    })
    await sleepReviews().deleteMany({ teamId: 'another-team', deviceId: 'third-box', at: at(2) })
  })
})
