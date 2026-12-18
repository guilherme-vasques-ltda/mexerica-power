import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { eraseWhere } from '../connections'
import { eventsFor } from '../events'

import { addFeed, deleteFeed, feedEvents, listFeeds, renameFeed } from './feeds'
import { calendarFeeds } from './store'

import type { FeedFetchDeps } from './fetch'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const owner = { teamId, userId, membership: 0 }
const saved = config.mexericaGoogleCalendar
const LINK = 'webcal://calendar.example.com/secret-token-123/basic.ics'
const ICS = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:f1',
  'DTSTART:20261220T130000Z',
  'DTEND:20261220T140000Z',
  'SUMMARY:Treino',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

let reads = 0
const web = (body = ICS): FeedFetchDeps => ({
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
  request: async () => {
    reads++

    return new Response(body)
  },
})
const window = { from: '2026-12-18T00:00:00Z', to: '2026-12-25T00:00:00Z' }

describe.skipIf(!process.env.TEST_MONGODB_URI)('calendars by link on MongoDB', () => {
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
    reads = 0
    await calendarFeeds().deleteMany({})
    await db().collection('mexerica_connection_policies').deleteMany({})
  })

  test('the link is stored sealed and the app sees only its host and a fingerprint', async () => {
    const feed = await addFeed(owner, { name: 'Academia', url: LINK }, web())
    const row = await calendarFeeds().findOne({})

    expect(feed.urlHint).toMatch(/^calendar\.example\.com\/…[0-9a-f]{4}$/u)
    expect(JSON.stringify(row)).not.toContain('secret-token')
    expect(JSON.stringify(await listFeeds(owner))).not.toContain('secret-token')
  })

  test('a page that is not a calendar is not added', async () => {
    await expect(addFeed(owner, { name: 'X', url: LINK }, web('<html/>'))).rejects.toMatchObject({
      code: 'feed_not_calendar',
    })
    expect(await calendarFeeds().countDocuments({})).toBe(0)
  })

  test('the same link twice is refused; rename and remove work only for the owner', async () => {
    const feed = await addFeed(owner, { name: 'Academia', url: LINK }, web())

    await expect(addFeed(owner, { name: 'De novo', url: LINK }, web())).rejects.toMatchObject({
      code: 'feed_duplicate',
    })
    const stranger = { ...owner, userId: new ObjectId().toHexString() }

    await expect(renameFeed(stranger, feed.id, 'Meu')).rejects.toMatchObject({
      code: 'calendar_feed_not_found',
    })
    expect((await renameFeed(owner, feed.id, 'Ginástica')).name).toBe('Ginástica')
    await expect(deleteFeed(stranger, feed.id)).rejects.toMatchObject({
      code: 'calendar_feed_not_found',
    })
    expect(await deleteFeed(owner, feed.id)).toEqual({ deleted: true })
  })

  test('events come from the link, read only, and a second read within minutes uses the copy', async () => {
    await addFeed(owner, { name: 'Academia', url: LINK }, web())
    const first = await feedEvents(owner, window, web())

    expect(first.events.map((event) => [event.title, event.canEdit])).toEqual([['Treino', false]])
    expect(first.sources[0]?.status).toBe('complete')
    expect(reads).toBe(1)
  })

  test("the Bot's saved permissions apply to a linked calendar too", async () => {
    const feed = await addFeed(owner, { name: 'Academia', url: LINK }, web())

    await db()
      .collection('mexerica_connection_policies')
      .insertOne({
        teamId,
        botId: 'bot-1',
        connection: `calendar-feed:${feed.id}`,
        mode: 'none',
        effects: [],
        revision: 1,
        updatedBy: userId,
        updatedAt: new Date(),
      })
    const bot = await eventsFor(owner, window, { kind: 'bot', botId: 'bot-1' })
    const person = await eventsFor(owner, window, { kind: 'person' })

    expect(bot.events).toEqual([])
    expect(person.events.map((event) => event.title)).toEqual(['Treino'])
  })

  test('erasing the person removes their links', async () => {
    await addFeed(owner, { name: 'Academia', url: LINK }, web())
    await eraseWhere({ userId })
    expect(await calendarFeeds().countDocuments({})).toBe(0)
  })
})
