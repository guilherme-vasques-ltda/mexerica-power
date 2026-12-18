import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { eraseWhere } from '../connections'
import { eventsFor } from '../events'
import { createGoogleCalendarRoutes } from '../routes'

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

  test('only the person signed in to the app lists, adds, renames and removes links, refused before any download', async () => {
    const mount = (caller: Record<string, unknown>) => {
      const root = new Hono()

      root.onError(errorHandler)
      root.use('*', async (c, next) => {
        for (const [key, value] of Object.entries({ userId, teamId, ...caller }))
          c.set(key as never, value)
        await next()
      })
      root.route('/g', createGoogleCalendarRoutes({}, web()).team)

      return (method: string, path: string, body?: unknown) =>
        root.request(`/g${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
    }

    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe Teste',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    const stored = await addFeed(owner, { name: 'Academia', url: LINK }, web())

    reads = 0
    for (const caller of [
      {},
      { sessionId: 's', agentRun: true },
      { cliToken: { kind: 'personal' } },
      { cliToken: { kind: 'agent', botSessionId: 'bot-1' } },
      { sessionId: 's', previewConversationOwnerUserId: userId },
    ]) {
      const call = mount(caller)

      for (const res of [
        await call('GET', ''),
        await call('POST', '/feeds', { name: 'Outra', url: LINK }),
        await call('PATCH', `/feeds/${stored.id}`, { name: 'Novo' }),
        await call('DELETE', `/feeds/${stored.id}`),
        await call('GET', `/events?from=${window.from}&to=${window.to}`),
      ]) {
        expect(res.status).toBe(403)
      }
    }
    expect(reads).toBe(0)
    expect((await listFeeds(owner)).map((feed) => feed.name)).toEqual(['Academia'])

    const person = mount({ sessionId: 'app-session' })
    const listed = (await (await person('GET', '')).json()) as { feedList: { id: string }[] }

    expect(listed.feedList.map((feed) => feed.id)).toEqual([stored.id])
    expect((await person('POST', '/feeds', { name: 'Outra', url: `${LINK}?outra` })).status).toBe(
      200,
    )
    expect(reads).toBe(1)
    expect((await person('PATCH', `/feeds/${stored.id}`, { name: 'Novo' })).status).toBe(200)
    expect((await person('DELETE', `/feeds/${stored.id}`)).status).toBe(200)
    expect((await listFeeds(owner)).map((feed) => feed.name)).toEqual(['Outra'])
  })
})
