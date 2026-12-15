import { afterAll, describe, expect, test } from 'bun:test'
import Redis from 'ioredis'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { claimAgentRunOrEnqueue } from '@/routes/agent/claim-or-enqueue'

import { listPendingUserMessages } from './pending-queue'
import { reserveSessionRun } from './run-store/reservation'

const redis = process.env.TEST_REDIS_URL ? new Redis(process.env.TEST_REDIS_URL) : null
let available = true

useRedis({
  redisEnabled: () => redis !== null,
  withRedis: async (op: (client: Redis) => unknown) => (available && redis ? op(redis) : null),
})
useDb({
  db: () => ({ collection: () => ({ findOne: async () => null }) }),
})

describe.skipIf(!redis)('overlap admission with a shared Redis lease', () => {
  afterAll(() => redis?.disconnect())

  test('skip observes another replica’s turn claim, but a maintenance lease allows parking', async () => {
    const userId = 'overlap-integration-user'
    const sessionId = crypto.randomUUID()
    const args = {
      userId,
      sessionId,
      overlapPolicy: 'skip' as const,
      message: {
        id: 'trigger-fire',
        renderedText: 'digest',
        source: 'agent.resource',
        receivedAt: new Date().toISOString(),
      },
    }
    const originalRedisEnabled = config.redis.enabled

    config.redis.enabled = true
    try {
      const turn = await reserveSessionRun(userId, sessionId, 'other-replica')

      expect(turn.mode).toBe('acquired')
      if (turn.mode !== 'acquired') throw new Error('Could not seed a turn reservation')
      try {
        expect(await claimAgentRunOrEnqueue(args)).toMatchObject({ mode: 'skipped' })
        expect(await listPendingUserMessages(userId, sessionId)).toEqual([])
      } finally {
        await turn.release()
      }
      const maintenance = await reserveSessionRun(userId, sessionId, 'operation:other-replica')

      expect(maintenance.mode).toBe('acquired')
      if (maintenance.mode !== 'acquired')
        throw new Error('Could not seed a maintenance reservation')
      try {
        expect(await claimAgentRunOrEnqueue(args)).toMatchObject({ mode: 'queued' })
        expect(await listPendingUserMessages(userId, sessionId)).toMatchObject([
          { id: 'trigger-fire' },
        ])
      } finally {
        await maintenance.release()
      }

      available = false
      await expect(
        claimAgentRunOrEnqueue({ ...args, sessionId: crypto.randomUUID() }),
      ).rejects.toMatchObject({
        code: 'trigger_admission_unavailable',
      })
    } finally {
      available = true
      config.redis.enabled = originalRedisEnabled
    }
  })
})
