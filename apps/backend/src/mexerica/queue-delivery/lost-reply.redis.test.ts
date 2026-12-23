// What the session queue does when Redis is slow, drops a reply or goes away, against a real Redis
// behind a proxy (flaky-redis.fixture.ts). Runs when TEST_REDIS_URL is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import {
  buildPendingUserMessage,
  drainPendingUserMessages,
  enqueuePendingUserMessage,
  pendingKey,
} from '@/lib/agent/pending-messages'
import { takePendingUserMessages } from '@/lib/agent/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'

import { flakyRedis } from './flaky-redis.fixture'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const url = process.env.TEST_REDIS_URL
const redis = url ? await flakyRedis(url) : null

useRedis({ withRedis: ((op: never) => redis!.withRedis(op)) as never })

const OWNER = 'lost-reply-owner'
const SESSION = 'lost-reply-session'
const agent = (text: string): PendingUserMessage =>
  buildPendingUserMessage({ renderedText: text, source: 'agent.thread', actorUserId: OWNER })
const stored = async () =>
  (await redis!.direct.lrange(pendingKey(OWNER, SESSION), 0, -1)).map(
    (raw) => (JSON.parse(raw) as PendingUserMessage).renderedText,
  )

/** Until it holds: what was put right in the background needs a moment. */
async function eventually(check: () => Promise<void>) {
  for (let i = 0; ; i++)
    try {
      return await check()
    } catch (error) {
      if (i > 60) throw error
      await Bun.sleep(100)
    }
}

// Here for its real Redis: each sender's app chooses the id of its own send.
describe.skipIf(!redis)('two people whose messages share an id', () => {
  const enabled = config.redis.enabled
  const mine = { ...agent('mine'), id: 'shared-id' }
  const theirs = { ...mine, renderedText: 'theirs', actorUserId: 'colleague' }

  beforeAll(() => {
    config.redis.enabled = true
  })
  beforeEach(async () => {
    const keys = await redis!.direct.keys(`*${OWNER}*`)

    if (keys.length) await redis!.direct.del(...keys)
    await enqueuePendingUserMessage(OWNER, SESSION, mine)
    await enqueuePendingUserMessage(OWNER, SESSION, theirs)
  })
  afterAll(() => {
    config.redis.enabled = enabled
  })

  test('a drain gives each one only their own', async () => {
    const drained = async (actor: string) =>
      (await drainPendingUserMessages(OWNER, SESSION, actor)).map((m) => m.renderedText)

    expect(await drained(OWNER)).toEqual(['mine'])
    expect(await stored()).toEqual(['theirs'])
    expect(await drained('colleague')).toEqual(['theirs'])
  })

  test('taking one leaves the other waiting', async () => {
    await takePendingUserMessages(OWNER, SESSION, [theirs])
    expect(await stored()).toEqual(['mine'])
  })
})

describe.skipIf(!redis)('a lost or late reply from Redis', () => {
  const enabled = config.redis.enabled

  beforeAll(() => {
    config.redis.enabled = true
  })
  beforeEach(async () => {
    redis!.recover()
    const keys = await redis!.direct.keys(`*${OWNER}*`)

    if (keys.length) await redis!.direct.del(...keys)
    await redis!.withRedis((c) => c.ping())
  })
  afterAll(() => {
    config.redis.enabled = enabled
    redis!.close()
  })

  test('a take whose reply is late still returns the message', async () => {
    const message = agent('late')

    await enqueuePendingUserMessage(OWNER, SESSION, message)
    redis!.fail('slow', 'late', 250)
    setTimeout(() => redis!.recover(), 200)
    expect((await takePendingUserMessages(OWNER, SESSION, [message])).map((m) => m.id)).toEqual([
      message.id,
    ])
    expect(await stored()).toEqual([])
  })

  test('a take whose connection is cut after Redis ran it still returns the message', async () => {
    const message = agent('cut')

    await enqueuePendingUserMessage(OWNER, SESSION, message)
    redis!.fail('cut', message.id)
    expect((await takePendingUserMessages(OWNER, SESSION, [message])).map((m) => m.id)).toEqual([
      message.id,
    ])
    expect(await stored()).toEqual([])
  })

  test('a take that never hears back leaves the messages waiting, in their order', async () => {
    const messages = [agent('one'), agent('two'), agent('three')]

    for (const message of messages) await enqueuePendingUserMessage(OWNER, SESSION, message)
    redis!.fail('slow', messages[0]!.id, 60_000)
    expect(await takePendingUserMessages(OWNER, SESSION, messages.slice(0, 2))).toEqual([])
    redis!.recover()
    await eventually(async () => {
      expect(await stored()).toEqual(['one', 'two', 'three'])
    })
  })

  test('a drain whose reply is late still returns what it took', async () => {
    await enqueuePendingUserMessage(OWNER, SESSION, agent('drained'))
    redis!.fail('slow', pendingKey(OWNER, SESSION), 250)
    setTimeout(() => redis!.recover(), 200)
    expect(
      (await drainPendingUserMessages(OWNER, SESSION, OWNER)).map((m) => m.renderedText),
    ).toEqual(['drained'])
    expect(await stored()).toEqual([])
  })

  test('a message stored behind a late reply is accepted, once', async () => {
    redis!.fail('slow', 'accepted', 250)
    setTimeout(() => redis!.recover(), 200)
    expect(await enqueuePendingUserMessage(OWNER, SESSION, agent('accepted'))).toBe(true)
    expect(await stored()).toEqual(['accepted'])
  })

  test('a message stored just before the connection was cut is accepted, once', async () => {
    redis!.fail('cut', 'resent')
    expect(await enqueuePendingUserMessage(OWNER, SESSION, agent('resent'))).toBe(true)
    expect(await stored()).toEqual(['resent'])
  })

  test('with Redis gone nothing is taken or accepted, and what waited is there when it is back', async () => {
    const message = agent('kept')

    await enqueuePendingUserMessage(OWNER, SESSION, message)
    redis!.fail('down')
    expect(await takePendingUserMessages(OWNER, SESSION, [message])).toEqual([])
    expect(await enqueuePendingUserMessage(OWNER, SESSION, agent('not accepted'))).toBe(false)
    redis!.recover()
    await eventually(async () => {
      expect(await redis!.withRedis((c) => c.ping())).toBe('PONG')
      expect(await stored()).toEqual(['kept'])
    })
    expect((await takePendingUserMessages(OWNER, SESSION, [message])).map((m) => m.id)).toEqual([
      message.id,
    ])
  })

  test('a message refused because Redis never answered is not left in the queue', async () => {
    redis!.fail('slow', 'refused', 60_000)
    expect(await enqueuePendingUserMessage(OWNER, SESSION, agent('refused'))).toBe(false)
    redis!.recover()
    await eventually(async () => {
      expect(await stored()).toEqual([])
    })
  })
})
