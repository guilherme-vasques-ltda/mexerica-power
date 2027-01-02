// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { originalAutomaticArchive } from '@/mexerica/task-completion/restore'

import {
  idleConversationFilter,
  nextSweepDelay,
  sweepOnOneReplica,
  withTheirBots,
} from './conversation-auto-archive'

let idleArchiveQueries = 0
let recoveryQueries = 0

useDb({
  db: () =>
    ({
      collection: () => ({
        find: (filter: Record<string, unknown>) => ({
          toArray: async () => [],
          batchSize: () => {
            if (filter.lastActiveAt) idleArchiveQueries += 1
            if (Array.isArray(filter.$and) && filter.$and[0] === originalAutomaticArchive)
              recoveryQueries += 1

            return (async function* () {})()
          },
        }),
      }),
    }) as never,
})

// Redis SET NX PX, shared by every replica in the test.
const claims = new Map<string, string>()

useRedis({
  redisEnabled: () => true,
  withRedis: (op) =>
    op({
      set: async (key: string, value: string) => {
        await Promise.resolve()
        if (claims.has(key)) return null
        claims.set(key, value)

        return 'OK'
      },
    } as never),
})

describe('idleConversationFilter', () => {
  const now = new Date('2026-09-11T12:00:00.000Z')

  test('targets unarchived Tasks, and Bots nobody wrote to, idle past the cutoff, honouring a manual restore', () => {
    const cutoff = new Date('2026-09-04T12:00:00.000Z')

    expect(idleConversationFilter(now, 7)).toEqual({
      archivedAt: { $exists: false },
      lastActiveAt: { $lt: cutoff },
      $and: [
        { $or: [{ avatar: { $exists: false } }, { messageCount: 0 }] },
        {
          $or: [{ archiveRestoredAt: { $exists: false } }, { archiveRestoredAt: { $lt: cutoff } }],
        },
        { 'metadata.source': { $ne: 'agent.berga' } },
        { projectBotOf: { $exists: false } },
        { skybergaChat: { $exists: false } },
      ],
    })
  })
})

describe('withTheirBots', () => {
  const chat = (name: string, agent?: string, userId = 'u1', teamId?: string) => ({
    name,
    userId,
    teamId,
    ...(agent === undefined ? {} : { agentSessionIds: [agent] }),
  })
  const bot = (sessionId: string, userId = 'u1', teamId?: string, name = sessionId) => ({
    sessionId,
    userId,
    teamId,
    name,
  })
  const pairs = (chats: ReturnType<typeof chat>[], bots: ReturnType<typeof bot>[]) =>
    withTheirBots(chats, bots).map((pair) => [pair.chat.name, pair.bot.name])

  test("keeps the chats' order and leaves out a chat whose Bot is missing or someone else's", () => {
    expect(
      pairs(
        [
          chat('second', 'b'),
          chat('gone', 'x'),
          chat('no agent'),
          chat('other owner', 'a', 'u2'),
          chat('other team', 'a', 'u1', 't2'),
          chat('first', 'a'),
          chat('again', 'b'),
        ],
        [bot('a'), bot('b')],
      ),
    ).toEqual([
      ['second', 'b'],
      ['first', 'a'],
      ['again', 'b'],
    ])
  })

  test('of Bots with one id, takes the first of the same owner and team', () => {
    expect(
      pairs(
        [chat('mine', 'a', 'u1', 't1')],
        [
          bot('a', 'u2', 't1', 'theirs'),
          bot('a', 'u1', 't2', 'other team'),
          bot('a', 'u1', 't1', 'mine'),
          bot('a', 'u1', 't1', 'later'),
        ],
      ),
    ).toEqual([['mine', 'mine']])
  })

  test('reads each Bot a fixed number of times, however many chats there are', () => {
    let reads = 0
    const size = 500
    const bots = Array.from({ length: size }, (_, i) => ({
      userId: 'u1',
      teamId: 't1',
      get sessionId() {
        reads += 1

        return `b${i}`
      },
    }))
    const chats = Array.from({ length: size }, (_, i) => chat(`c${i}`, `b${i}`, 'u1', 't1'))

    expect(withTheirBots(chats, bots)).toHaveLength(size)
    expect(reads).toBeLessThanOrEqual(size * 2)
  })
})

describe('sweepOnOneReplica', () => {
  test('two replicas run recovery once without looking for idle Tasks by default', async () => {
    idleArchiveQueries = 0
    recoveryQueries = 0
    claims.clear()
    await Promise.all([sweepOnOneReplica(), sweepOnOneReplica()])
    expect(recoveryQueries).toBe(1)
    // The next hour, once the claim has expired, sweeps again.
    claims.clear()
    await sweepOnOneReplica()
    expect(recoveryQueries).toBe(2)
    expect(idleArchiveQueries).toBe(0)
  })

  // A deploy starts replicas while the claim of one that is gone still holds; ticking again
  // only an hour later left 1 h 50 min between two sweeps.
  test('a replica refused the hour asks again a minute later, not an hour later', async () => {
    claims.clear()
    expect(await sweepOnOneReplica()).toBe(true)
    expect(await sweepOnOneReplica()).toBe(false)
    expect(nextSweepDelay(false)).toBe(60_000)
    expect(nextSweepDelay(true)).toBe(60 * 60_000)
  })
})
