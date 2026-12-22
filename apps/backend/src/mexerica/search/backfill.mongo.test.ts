// Original clean-room tests for Mexerica (MEP-898).
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import {
  BACKFILL_BATCH_SIZE,
  BACKFILL_STATE_ID,
  isSearchBackfillPending,
  runMessageSearchBackfill,
} from './backfill'
import { messageSearchIndex, searchBackfillState } from './store'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()

async function clean() {
  await Promise.all([
    agentMessages().deleteMany({}),
    agentConversations().deleteMany({ teamId }),
    messageSearchIndex().deleteMany({}),
    searchBackfillState().deleteMany({}),
  ])
}

async function seed(count: number) {
  const sessionId = randomUUID()
  const at = new Date('2026-12-01T00:00:00Z')

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title: 'History',
    firstMessage: 'message 0',
    messageCount: count,
    createdAt: at,
    lastActiveAt: at,
  })
  await agentMessages().insertMany(
    Array.from({ length: count }, (_, index) => ({
      sessionId,
      userId,
      messageId: `${sessionId}-${index}`,
      index,
      role: 'user' as const,
      parts: [{ type: 'text', text: `message ${index}` }],
      createdAt: at,
      updatedAt: at,
    })),
  )
}

describe.skipIf(!database)('message search backfill on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(clean)
  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test.each([1, BACKFILL_BATCH_SIZE, BACKFILL_BATCH_SIZE + 1])(
    'finishes and releases its lease with %i messages',
    async (count) => {
      await seed(count)
      await runMessageSearchBackfill({ leaseOwner: 'worker-1', sleep: async () => {} })

      const state = await searchBackfillState().findOne({ _id: BACKFILL_STATE_ID })

      expect(state?.completedAt).toBeInstanceOf(Date)
      expect(state?.leaseOwner).toBeUndefined()
      expect(state?.leaseUntil).toBeUndefined()
      expect(await messageSearchIndex().countDocuments({ teamId })).toBe(count)
      expect(await isSearchBackfillPending()).toBe(false)
    },
  )
})
