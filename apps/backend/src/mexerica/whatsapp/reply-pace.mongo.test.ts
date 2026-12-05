import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Collection } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { DEFAULT_REPLY_LIMITS } from './reply-limits'
import { forgetPace, nextReplyAt, reserveReply } from './reply-pace'

const hasMongo = Boolean(process.env.TEST_MONGODB_URI)
const bot = 'bot_pace'
const limits = { delaySeconds: 20, perMinute: 3, contactGapSeconds: 30, anyGapSeconds: 10 }
const t0 = new Date('2026-12-05T12:00:00Z')
const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000)

describe('reply pace', () => {
  test('each limit holds the next reply back on its own', () => {
    const none = { recent: [], lastAt: null, chats: {} }

    expect(nextReplyAt(null, limits, 'a', null, t0)).toBe(0)
    expect(nextReplyAt(none, limits, 'a', at(-5), t0)).toBe(at(15).getTime())
    expect(nextReplyAt({ ...none, lastAt: at(-4) }, limits, 'a', null, t0)).toBe(at(6).getTime())
    expect(nextReplyAt({ ...none, chats: { a: at(-10) } }, limits, 'a', null, t0)).toBe(
      at(20).getTime(),
    )
    expect(nextReplyAt({ ...none, chats: { b: at(-10) } }, limits, 'a', null, t0)).toBe(0)
    const full = { ...none, recent: [at(-50), at(-40), at(-30)] }

    expect(nextReplyAt(full, limits, 'a', null, t0)).toBe(at(10).getTime())
    expect(
      nextReplyAt({ ...none, recent: [at(-70), at(-40), at(-30)] }, limits, 'a', null, t0),
    ).toBe(0)
  })
})

describe.skipIf(!hasMongo)('reply pace with MongoDB', () => {
  const pace = () => db().collection('mexerica_whatsapp_pace')

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await pace().deleteMany({ _id: bot } as never)
  })
  afterAll(async () => {
    await pace().deleteMany({ _id: bot } as never)
    await closeDb()
  })

  test('copies racing for the same minute never pass more replies than it allows', async () => {
    const open = {
      ...DEFAULT_REPLY_LIMITS,
      delaySeconds: 0,
      contactGapSeconds: 0,
      anyGapSeconds: 0,
    }
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        reserveReply(bot, `c${i}`, { ...open, perMinute: 3 }, null),
      ),
    )

    const passed = answers.filter((answer) => answer.ok).length

    expect(passed).toBeGreaterThan(0)
    expect(passed).toBeLessThanOrEqual(3)
    expect((await pace().findOne({ _id: bot } as never))?.recent).toHaveLength(passed)
  })

  test('a reply taken counts for the gaps; one refused leaves no trace', async () => {
    const clock = () => t0

    expect(await reserveReply(bot, 'a', limits, null, clock)).toEqual({
      ok: true,
      by: expect.any(String),
    })
    expect(await reserveReply(bot, 'b', limits, null, clock)).toEqual({ ok: false, waitMs: 10_000 })
    expect(await reserveReply(bot, 'b', limits, null, () => at(10))).toEqual({
      ok: true,
      by: expect.any(String),
    })
    expect(await reserveReply(bot, 'a', limits, null, () => at(20))).toEqual({
      ok: false,
      waitMs: 10_000,
    })
    const doc = await pace().findOne({ _id: bot } as never)

    expect(doc?.recent).toHaveLength(2)
  })

  test('a reply forgets only the pace it wrote, never a later one, even after a fresh start', async () => {
    const first = await reserveReply(bot, 'a', limits, null, () => t0)
    const second = await reserveReply(bot, 'b', limits, null, () => at(10))

    await forgetPace(bot, first.ok ? first.by : undefined)
    expect(await pace().findOne({ _id: bot } as never)).not.toBeNull()
    await forgetPace(bot)
    const fresh = await reserveReply(bot, 'c', limits, null, () => at(20))

    await forgetPace(bot, second.ok ? second.by : undefined)
    await forgetPace(bot, first.ok ? first.by : undefined)
    expect(await pace().findOne({ _id: bot } as never)).not.toBeNull()
    await forgetPace(bot, fresh.ok ? fresh.by : undefined)
    expect(await pace().findOne({ _id: bot } as never)).toBeNull()
  })

  test('a reply that read a pace since deleted and started again never writes over the new one', async () => {
    await reserveReply(bot, 'a', limits, null, () => t0)
    const read = Object.getOwnPropertyDescriptor(Collection.prototype, 'findOne')?.value as (
      ...args: never[]
    ) => Promise<unknown>
    let raced = false

    Collection.prototype.findOne = async function (this: Collection, ...args: never[]) {
      const doc = await read.apply(this, args)

      if (!raced && this.collectionName === 'mexerica_whatsapp_pace') {
        raced = true
        await pace().deleteOne({ _id: bot } as never)
        await pace().insertOne({
          _id: bot,
          v: 1,
          by: 'new',
          recent: [],
          lastAt: null,
          chats: {},
        } as never)
      }

      return doc
    } as never
    try {
      await reserveReply(bot, 'b', limits, null, () => at(25))
    } finally {
      Collection.prototype.findOne = read as never
    }
    const doc = await pace().findOne({ _id: bot } as never)

    expect(raced).toBe(true)
    expect(Object.keys(doc?.chats ?? {})).not.toContain('a')
  })
})
