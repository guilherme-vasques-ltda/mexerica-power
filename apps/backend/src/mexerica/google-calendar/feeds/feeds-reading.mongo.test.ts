// When a calendar by link was read: the instant of the cached copy, not of the answer.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { addFeed, feedEvents } from './feeds'
import { calendarFeeds } from './store'

import type { FeedFetchDeps } from './fetch'

const owner = {
  teamId: new ObjectId().toHexString(),
  userId: new ObjectId().toHexString(),
  membership: 0,
}
const saved = config.mexericaGoogleCalendar
const ICS = ['BEGIN:VCALENDAR', 'END:VCALENDAR'].join('\r\n')
const window = { from: '2026-12-18T00:00:00Z', to: '2026-12-25T00:00:00Z' }
const ADDED = Date.parse('2026-12-20T12:00:00.000Z')

const web = (at: number, answer: () => Response): FeedFetchDeps & { now: () => number } => ({
  now: () => at,
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
  request: async () => answer(),
})
const good = () => new Response(ICS)
const down = () => new Response('', { status: 503 })

describe.skipIf(!process.env.TEST_MONGODB_URI)('when a calendar by link was read', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    config.mexericaGoogleCalendar = saved
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaGoogleCalendar = {
      ...saved,
      enabled: false,
      feedsEnabled: true,
      encryptionKey: 'b'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    await calendarFeeds().deleteMany({})
  })

  test('within five minutes it is the copy’s instant; after that a failure gives a reason', async () => {
    await addFeed(
      owner,
      { name: 'Academia', url: 'https://calendar.example.com/a.ics' },
      web(ADDED, good),
    )
    const cached = await feedEvents(owner, window, web(ADDED + 4 * 60_000, down))

    expect(cached.sources[0]).toMatchObject({
      status: 'complete',
      readAt: new Date(ADDED).toISOString(),
    })
    const failed = await feedEvents(owner, window, web(ADDED + 6 * 60_000, down))

    expect(failed.sources[0]).toMatchObject({ status: 'unavailable', reason: 'failed' })
    expect(failed.sources[0]).not.toHaveProperty('readAt')
    const again = await feedEvents(owner, window, web(ADDED + 7 * 60_000, good))

    expect(again.sources[0]).toHaveProperty('readAt', new Date(ADDED + 7 * 60_000).toISOString())
  })
})
