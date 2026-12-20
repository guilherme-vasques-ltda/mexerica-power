import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { DelayedError } from 'bullmq'
import Redis from 'ioredis'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { executeResourceBatch } from '@/lib/agent/resource-turn'
import { runResourceJob } from '@/lib/agent/resource-window'
import { activeRunReservationKey } from '@/lib/agent/run-store/shared'
import { useTurnRunner } from '@/lib/agent/turn-runner-testing'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'

import { holdMergeDelivery } from './delivery'
import {
  deliver,
  get,
  list,
  memberId,
  mergedAt,
  prepareFixture,
  task,
  userId,
} from './merge-test-fixture'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ResourceTurn } from '@/lib/agent/resource-webhook'

const redisURL = process.env.TEST_REDIS_URL
const enabled = Boolean(process.env.TEST_MONGODB_URI && redisURL)

describe.skipIf(!enabled)('human merge delivery', () => {
  let redis: Redis
  let queue: ResourceTurn[]

  if (enabled) {
    prepareFixture()
    useRedis({ withRedis: (op) => op(redis), redisEnabled: () => true })
    useThreadQueue({
      enqueueResourceTurn: async (job) => {
        await holdMergeDelivery(job)
        queue.push(job)
      },
      inspectQueuedJob: async () => ({ kind: 'admitted', state: 'waiting' }),
    })
  }
  const changeFinish = enabled ? useTurnRunner({}) : null

  beforeAll(() => {
    redis = new Redis(redisURL!)
  })
  beforeEach(() => {
    queue = []
  })
  afterAll(() => redis.disconnect())

  for (const finishReason of ['end_turn', 'length']) {
    test(`a merge delivered with ${finishReason} ${finishReason === 'end_turn' ? 'settles' : 'stays active'}`, async () => {
      const sessionId = await task()

      changeFinish?.({
        runAgentForTrigger: async ({ messages }) => {
          expect(await redis.exists(activeRunReservationKey(userId, sessionId))).toBe(1)
          const now = new Date()
          const last = messages.at(-1)!
          const fields = { sessionId, userId, createdAt: now, updatedAt: now }

          await agentMessages().insertMany([
            {
              ...fields,
              messageId: last.id,
              role: 'user',
              index: 1,
              parts: last.parts,
              metadata: last.metadata as MessageMetadata,
            },
            { ...fields, messageId: randomUUID(), role: 'assistant', index: 2, parts: [] },
          ])
          await agentConversations().updateOne(
            { sessionId },
            {
              $set: {
                activitySeq: 1,
                messageCount: 3,
                lastActiveAt: now,
                transcriptWrittenAt: now,
              },
            },
          )

          return { status: 'completed', finishReason }
        },
      })
      await deliver(true)
      expect(queue).toHaveLength(1)
      const data = queue[0]!
      const job = { data, moveToDelayed: async () => {} }
      const prefix = `atlas:resource-wake:{${sessionId}}:`

      try {
        expect(data.mergedAt).toBe(mergedAt)
        expect((await get(sessionId))?.taskCompletionPendingMerges).toEqual([data.messageId])
        expect(await list(userId, 'active')).toEqual([sessionId])
        await expect(runResourceJob(job, 'fixture', executeResourceBatch)).rejects.toBeInstanceOf(
          DelayedError,
        )
        await redis.del(`${prefix}open`)
        expect((await runResourceJob(job, 'fixture', executeResourceBatch)).executed).toBe(true)
        expect((await get(sessionId))?.taskCompletionPendingMerges).toEqual([])
        expect(await list(userId, 'active')).toEqual(finishReason === 'end_turn' ? [] : [sessionId])
        expect(await list(memberId, 'settled', 'shared')).toEqual(
          finishReason === 'end_turn' ? [sessionId] : [],
        )
      } finally {
        await redis.del(
          `${prefix}open`,
          `${prefix}event:${data.messageId}`,
          `${prefix}batch:${data.messageId}`,
        )
      }
    })
  }
})
