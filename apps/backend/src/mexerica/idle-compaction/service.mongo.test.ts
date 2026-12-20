// Idle warm compaction against real MongoDB: verifies unique (sessionId, turnId),
// atomic claim across concurrent workers, cancellation, expiry, and failure state.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import {
  cancelPendingCompactions,
  claimNextDueCompaction,
  enqueueIdleCompaction,
  expireStaleCompactions,
  finishCompaction,
  hasThresholdAttempt,
  idleCompactions,
  rearmThresholdAttempts,
  setupIdleCompactionIndexes,
} from './store'

const sessionId = `idle-compact-test-${new ObjectId().toHexString()}`
const userId = new ObjectId().toHexString()
const T0 = new Date('2026-12-19T02:00:00.000Z')
const after = (ms: number) => new Date(T0.getTime() + ms)

const newIntent = (turnId: string, overrides: Record<string, unknown> = {}) => ({
  sessionId,
  userId,
  turnId,
  source: 'cron_trigger' as const,
  sourceId: 'trig-1',
  compactAt: T0,
  deadlineAt: after(4 * 60_000 + 15_000),
  expiresAt: after(5 * 60_000),
  nextScheduledRunAt: after(60 * 60_000),
  contextTokens: 150_000,
  ttlMs: 5 * 60_000,
  reason: 'next_run_after_cache_expiry',
  createdAt: T0,
  updatedAt: T0,
  ...overrides,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('idle compaction store', () => {
  beforeAll(async () => {
    await connectDb()
    await setupIdleCompactionIndexes()
  })
  beforeEach(async () => {
    await idleCompactions().deleteMany({ sessionId })
  })
  afterAll(async () => {
    await idleCompactions().deleteMany({ sessionId })
    await closeDb()
  })

  test('enforces idempotency per (sessionId, turnId)', async () => {
    const first = await enqueueIdleCompaction(newIntent('turn-dup'))
    const second = await enqueueIdleCompaction(newIntent('turn-dup'))

    expect(first.inserted).toBe(true)
    expect(second.inserted).toBe(false)
    expect(await idleCompactions().countDocuments({ sessionId, turnId: 'turn-dup' })).toBe(1)
  })

  test('shares a turn key across policies and rearms only the matching model after a lower reading', async () => {
    const threshold = {
      ...newIntent('shared-turn'),
      source: 'context_threshold' as const,
      threshold: {
        model: 'test-model',
        epoch: 'epoch',
        revision: 1,
        replyId: 'reply',
        limit: 1_000_000,
      },
    }

    await enqueueIdleCompaction(threshold)
    expect((await enqueueIdleCompaction(newIntent('shared-turn'))).inserted).toBe(false)

    const claimed = await claimNextDueCompaction(after(1_000), 'worker', 60_000)

    expect(claimed?.turnId).toBe('shared-turn')
    await finishCompaction(claimed!._id, 'worker', 'failed', {}, after(2_000))
    expect(await hasThresholdAttempt(sessionId, 'test-model', after(3_000))).toBe(true)
    await rearmThresholdAttempts(sessionId, 'other-model', after(3_000))
    expect(await hasThresholdAttempt(sessionId, 'test-model', after(3_000))).toBe(true)
    await rearmThresholdAttempts(sessionId, 'test-model', after(3_000))
    expect(await hasThresholdAttempt(sessionId, 'test-model', after(4_000))).toBe(false)
  })

  test('claimNextDueCompaction atomically assigns a single worker', async () => {
    await enqueueIdleCompaction(newIntent('turn-race'))
    const [a, b] = await Promise.all([
      claimNextDueCompaction(after(1_000), 'worker-a', 60_000),
      claimNextDueCompaction(after(1_000), 'worker-b', 60_000),
    ])

    expect([a, b].filter(Boolean)).toHaveLength(1)
  })

  test('cancels pending intents on new turn and expires stale ones', async () => {
    await enqueueIdleCompaction(
      newIntent('turn-warm', { deadlineAt: after(4 * 60_000), expiresAt: after(5 * 60_000) }),
    )
    await enqueueIdleCompaction(
      newIntent('turn-cold', { deadlineAt: after(10_000), expiresAt: after(55_000) }),
    )

    expect(await expireStaleCompactions(after(30_000))).toBe(1)
    expect(await cancelPendingCompactions(sessionId, 'new_turn_started', after(31_000))).toBe(1)

    const cold = await idleCompactions().findOne({ sessionId, turnId: 'turn-cold' })
    const warm = await idleCompactions().findOne({ sessionId, turnId: 'turn-warm' })

    expect(cold?.status).toBe('expired')
    expect(warm?.status).toBe('cancelled')
    expect(warm?.reason).toBe('new_turn_started')
  })

  test('marks running intent whose lease expired while still warm as failed worker_lost', async () => {
    const { id } = await enqueueIdleCompaction(newIntent('turn-lost'))

    await claimNextDueCompaction(after(1_000), 'dead-worker', 10_000)
    expect(await expireStaleCompactions(after(20_000))).toBe(1)
    const doc = await idleCompactions().findOne({ _id: id! })

    expect(doc?.status).toBe('failed')
    expect(doc?.reason).toBe('worker_lost')
  })

  test('finishCompaction records terminal failure only for owning worker', async () => {
    const { id } = await enqueueIdleCompaction(newIntent('turn-fail'))
    const claimed = await claimNextDueCompaction(after(1_000), 'owner', 60_000)

    expect(claimed?._id.equals(id!)).toBe(true)
    expect(await finishCompaction(id!, 'other', 'failed', { error: 'wrong' }, after(2_000))).toBe(
      false,
    )
    expect(await finishCompaction(id!, 'owner', 'failed', { error: 'boom' }, after(2_000))).toBe(
      true,
    )
    const doc = await idleCompactions().findOne({ _id: id! })

    expect(doc?.status).toBe('failed')
    expect(doc?.error).toBe('boom')
  })
})
