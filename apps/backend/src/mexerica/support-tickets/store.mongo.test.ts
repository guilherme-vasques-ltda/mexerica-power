import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { supportImages } from './image-store'
import { mongoSupportReportStore as store, supportQuotas, supportReports } from './store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const T0 = new Date('2099-03-20T12:00:00Z')
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000)
const person = `p-${tag}`
const draft = {
  userId: person,
  teamId: `t-${tag}`,
  sessionId: `s-${tag}`,
  origin: 'bot' as const,
  kind: 'bug' as const,
  title: 'The chat froze',
  description: 'After sending a message the chat stopped scrolling.',
}

describe.skipIf(!mongoEnabled)('support reports in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await supportReports().deleteMany({ teamId: draft.teamId })
    await supportImages().deleteMany({ teamId: draft.teamId })
    await supportQuotas().deleteMany({ _id: { $regex: tag } })
    await closeDb()
  })

  test('a proposal is decided once, only by its person, only while open', async () => {
    const a = await store.create(draft, at(0), 60 * 60_000)
    const id = a._id.toHexString()

    expect(a.purgeAt).toBeInstanceOf(Date)
    expect(await store.decide(id, 'someone-else', 'new', {}, at(1))).toBeNull()
    const results = await Promise.all([
      store.decide(id, person, 'new', { platform: 'macos' }, at(1)),
      store.decide(id, person, 'dismissed', {}, at(1)),
    ])

    expect(results.filter(Boolean)).toHaveLength(1)
    const late = await store.create(draft, at(0), 60_000)

    expect(await store.decide(late._id.toHexString(), person, 'new', {}, at(5))).toBeNull()
  })

  test('sending keeps the ticket: the purge time is gone', async () => {
    const a = await store.create(draft, at(0), 60 * 60_000)
    const sent = await store.decide(a._id.toHexString(), person, 'new', {}, at(1))

    expect(sent?.status).toBe('new')
    expect(sent?.purgeAt).toBeUndefined()
    expect((await store.setStatus(a._id.toHexString(), 'resolved', 'admin', at(2)))?.status).toBe(
      'resolved',
    )
  })

  test('the list shows sent tickets only, newest first, page by page', async () => {
    const page = await store.list({}, 1)

    expect(page.tickets.every((t) => ['new', 'in_review', 'resolved'].includes(t.status))).toBe(
      true,
    )
    expect(page.tickets).toHaveLength(1)
    if (page.next) {
      const next = await store.list({ before: page.next }, 50)

      expect(next.tickets.every((t) => t._id.toHexString() < page.next!)).toBe(true)
    }
  })

  test('one send every 5 minutes, five a day, races included', async () => {
    const who = `q-${tag}`
    const first = await Promise.all([
      store.consumeQuota(who, at(0)),
      store.consumeQuota(who, at(0)),
    ])

    expect(first.filter((r) => r.ok)).toHaveLength(1)
    expect(await store.consumeQuota(who, at(4))).toMatchObject({ ok: false, reason: 'interval' })
    for (const minute of [6, 12, 18, 24])
      expect((await store.consumeQuota(who, at(minute))).ok).toBe(true)
    expect(await store.consumeQuota(who, at(30))).toMatchObject({ ok: false, reason: 'day' })
    expect((await store.consumeQuota(who, at(24 * 60 + 1))).ok).toBe(true)
  })

  test('screenshots are kept apart, in order, and the fix version only goes with resolved', async () => {
    const report = await store.create(draft, at(0), 60 * 60_000)
    const id = report._id.toHexString()
    const shots = [
      Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9]),
      Buffer.from([0xff, 0xd8, 2, 0xff, 0xd9]),
    ]

    await store.saveImages(report, [shots[1]!], at(1))
    await store.saveImages(report, shots, at(1))
    expect(await store.image(id, 1)).toBeNull()
    expect((await supportImages().findOne({ reportId: report._id, index: 0 }))?.purgeAt).toEqual(
      new Date(at(1).getTime() + 86_400_000),
    )
    await store.keepImages(id)
    expect((await store.image(id, 1))?.equals(shots[1]!)).toBe(true)
    expect(await supportImages().countDocuments({ reportId: report._id })).toBe(2)
    expect(await store.image(id, 2)).toBeNull()
    await store.decide(id, person, 'new', { images: 2 }, at(1))
    expect((await store.setStatus(id, 'resolved', 'admin', at(2), '0.173.0'))?.fixedIn).toBe(
      '0.173.0',
    )
    expect(
      (await store.setStatus(id, 'in_review', 'admin', at(3), '0.173.0'))?.fixedIn,
    ).toBeUndefined()
    await store.dropImages(id)
    expect(await store.image(id, 0)).toBeNull()
  })
})
