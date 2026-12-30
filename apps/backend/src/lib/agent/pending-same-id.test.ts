// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A send under the id of one still waiting: a copy takes no second slot, a different
// message is refused and the first one stays. The Redis half needs TEST_REDIS_URL (CI sets it).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import Redis from 'ioredis'
import { config } from '@/config'
import { useRedis } from '@/lib/test/doubles/redis'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from './pending-messages'
import { listPendingUserMessages } from './pending-queue'
import { sentContentHash } from './sent-content-hash'
import { requeueTurnQueue } from './session-released'

import type { PendingUserMessage } from './pending-message-types'

const REDIS_URL = process.env.TEST_REDIS_URL ?? ''
const USER = 'same-id-user'
const SESSION = 'same-id-session'

const send = (text: string, id = 'm1'): PendingUserMessage => ({
  ...buildPendingUserMessage({ renderedText: text, source: 'app', actorUserId: USER }),
  id,
  contentHash: sentContentHash(USER, [{ type: 'text', text }]),
})

const enqueue = (message: PendingUserMessage) =>
  enqueuePendingUserMessage(USER, SESSION, message, true)
const waiting = async () =>
  (await listPendingUserMessages(USER, SESSION)).map((message) => message.renderedText)

function cases() {
  beforeEach(async () => {
    await clearPendingUserMessages(USER, SESSION)
  })

  test('a copy of a waiting message is accepted and takes no second slot', async () => {
    expect(await enqueue(send('hello'))).toBe(true)
    expect(await enqueue(send('hello'))).toBe(true)
    expect(await waiting()).toEqual(['hello'])
  })

  test('a pending recovery does not take the next scheduled run’s queue slot', async () => {
    const fire = buildPendingUserMessage({
      renderedText: 'Prepare the internal report.',
      source: 'agent.resource',
      metadata: {
        version: 1,
        source: 'agent.resource',
        sender: { type: 'system', id: 'trigger:1', displayName: 'Schedule' },
        resourceUrl: '/teams/team/triggers/1',
        sentAt: new Date().toISOString(),
      },
    })
    const recovery = {
      ...fire,
      id: 'recovery',
      routineRecovery: 'decision-1',
      ownTurn: true as const,
    }

    await enqueue(recovery)
    await enqueue(recovery)
    await enqueue(fire)
    expect((await listPendingUserMessages(USER, SESSION)).map(({ id }) => id)).toEqual([
      'recovery',
      fire.id,
    ])
  })

  test('a different message under its id is refused, and the first one stays', async () => {
    expect(await enqueue(send('first'))).toBe(true)
    await expect(enqueue(send('second'))).rejects.toMatchObject({
      status: 409,
      code: 'message_id_conflict',
    })
    expect(await waiting()).toEqual(['first'])
  })

  test('of different messages sent at once under one id, exactly one is accepted', async () => {
    const results = await Promise.allSettled(
      ['a', 'b', 'c', 'd'].map((text) => enqueue(send(text))),
    )

    expect(results.filter((result) => result.status === 'fulfilled' && result.value)).toHaveLength(
      1,
    )
    expect(
      results.filter(
        (result) => result.status === 'rejected' && result.reason.code === 'message_id_conflict',
      ),
    ).toHaveLength(3)
    expect(await waiting()).toHaveLength(1)
  })

  test('an entry queued without a hash refuses nothing', async () => {
    const { contentHash: _, ...old } = send('queued by an older server')

    expect(await enqueue(old)).toBe(true)
    expect(await enqueue(send('something else'))).toBe(true)
    expect(await waiting()).toEqual(['queued by an older server'])
  })

  test('putting back a different message under a waiting id keeps the waiting one', async () => {
    await enqueue(send('waiting'))
    await requeueTurnQueue(USER, SESSION, [send('released')])
    expect(await waiting()).toEqual(['waiting'])
  })
}

describe('same id in one process', cases)

const client = REDIS_URL ? new Redis(REDIS_URL) : null

// Drop replies after Redis executes the command, so the retry runs the real script.
let lostReplies = 0

useRedis({
  withRedis: async (op) => {
    if (!client) return null
    const result = await op(client)

    if (!lostReplies) return result
    lostReplies--

    return null
  },
  claimRun: async () => true,
})
describe.skipIf(!client)('same id in Redis', () => {
  const saved = config.redis.enabled

  beforeAll(() => {
    config.redis.enabled = true
  })
  afterAll(async () => {
    try {
      await clearPendingUserMessages(USER, SESSION)
    } finally {
      config.redis.enabled = saved
      client?.disconnect()
    }
  })
  test('a refused copy cannot withdraw the waiting message even if every enqueue reply is lost', async () => {
    expect(await enqueue(send('first'))).toBe(true)
    lostReplies = 3
    try {
      expect(await enqueue(send('second'))).toBe(false)
      expect(lostReplies).toBe(0)
    } finally {
      lostReplies = 0
    }
    expect(await waiting()).toEqual(['first'])
  })
  cases()
})
