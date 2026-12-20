// Persistent store for idle warm compaction intents (MEP-1208).
// Uses atomic MongoDB updates so multiple replicas never double-compact a turn
// and pending intents survive process restarts while the prompt cache is still warm.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { IDLE_COMPACTION_RETENTION_MS } from './policy'

import type { Collection, ObjectId } from 'mongodb'

export type IdleCompactionStatus =
  | 'pending'
  | 'threshold_pending'
  | 'running'
  | 'completed'
  | 'skipped'
  | 'expired'
  | 'cancelled'
  | 'failed'

export type IdleCompactionSource = 'cron_trigger' | 'loop'
export type ThresholdCompaction = {
  replyId: string
  model: string
  epoch: string
  revision: number
  limit: number
  rearmed?: true
}

export type IdleCompactionIntent = {
  _id: ObjectId
  sessionId: string
  userId: string
  teamId?: string
  turnId: string
  source: IdleCompactionSource | 'context_threshold'
  sourceId: string
  status: IdleCompactionStatus
  compactAt: Date
  /** Hard cutoff (`expiresAt - safetyMarginMs`): claims/executions must not start at or after this. */
  deadlineAt: Date
  expiresAt: Date
  nextScheduledRunAt?: Date
  contextTokens: number
  ttlMs?: number
  threshold?: ThresholdCompaction
  /** Conversation `activitySeq` at scheduling time; if it advances, a newer turn ran. */
  expectedActivitySeq?: number
  claimedAt?: Date
  claimLeaseUntil?: Date
  workerId?: string
  reason?: string
  error?: string
  createdAt: Date
  updatedAt: Date
  expireAt: Date
}

export type NewIdleCompactionIntent = Omit<
  IdleCompactionIntent,
  '_id' | 'status' | 'claimedAt' | 'claimLeaseUntil' | 'workerId' | 'error' | 'expireAt'
> & {
  status?: 'pending'
  expireAt?: Date
}

export const IDLE_COMPACTION_COLLECTION = 'mexerica_idle_compactions'

const pendingStatuses: IdleCompactionStatus[] = ['pending', 'threshold_pending']

export const idleCompactions = (): Collection<IdleCompactionIntent> =>
  db().collection<IdleCompactionIntent>(IDLE_COMPACTION_COLLECTION)

export const retentionExpiry = (now: Date): Date =>
  new Date(now.getTime() + IDLE_COMPACTION_RETENTION_MS)

export async function setupIdleCompactionIndexes(): Promise<void> {
  const c = idleCompactions()

  await c.createIndex(
    { sessionId: 1, turnId: 1 },
    { unique: true, name: 'idle_compaction_session_turn_unique' },
  )
  await c.createIndex(
    { status: 1, compactAt: 1, deadlineAt: 1 },
    { name: 'idle_compaction_due_sweep' },
  )
  await c.createIndex({ sessionId: 1, status: 1 }, { name: 'idle_compaction_session_status' })
  await c.createIndex(
    { sessionId: 1, 'threshold.model': 1 },
    {
      name: 'idle_compaction_session_model',
      partialFilterExpression: { source: 'context_threshold' },
    },
  )
  await c.createIndex({ expireAt: 1 }, { name: 'idle_compaction_expire', expireAfterSeconds: 0 })
}

export async function enqueueIdleCompaction(
  intent: NewIdleCompactionIntent,
): Promise<{ inserted: boolean; id?: ObjectId }> {
  try {
    const doc = {
      ...intent,
      status: intent.source === 'context_threshold' ? 'threshold_pending' : 'pending',
      expireAt: intent.expireAt ?? retentionExpiry(intent.createdAt),
    } as IdleCompactionIntent
    const result = await idleCompactions().insertOne(doc)

    return { inserted: true, id: result.insertedId }
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return { inserted: false }
    }
    throw error
  }
}

export async function cancelPendingCompactions(
  sessionId: string,
  reason: string,
  now = new Date(),
): Promise<number> {
  const result = await idleCompactions().updateMany(
    { sessionId, status: { $in: pendingStatuses } },
    {
      $set: {
        status: 'cancelled',
        reason,
        updatedAt: now,
        expireAt: retentionExpiry(now),
      },
    },
  )

  return result.modifiedCount
}

const thresholdAttemptFilter = (sessionId: string, model: string) => ({
  sessionId,
  source: 'context_threshold' as const,
  'threshold.model': model,
  'threshold.rearmed': { $ne: true },
  status: { $in: ['running', 'completed', 'failed'] as IdleCompactionStatus[] },
})

export async function hasThresholdAttempt(sessionId: string, model: string, before: Date) {
  return Boolean(
    await idleCompactions().findOne(
      { ...thresholdAttemptFilter(sessionId, model), createdAt: { $lt: before } },
      { projection: { _id: 1 } },
    ),
  )
}

export async function rearmThresholdAttempts(sessionId: string, model: string, before: Date) {
  await idleCompactions().updateMany(
    { ...thresholdAttemptFilter(sessionId, model), createdAt: { $lt: before } },
    { $set: { 'threshold.rearmed': true } },
  )
}

export async function expireStaleCompactions(now = new Date()): Promise<number> {
  const pastCutoff = { $or: [{ deadlineAt: { $lte: now } }, { expiresAt: { $lte: now } }] }
  const expiredPending = await idleCompactions().updateMany(
    { status: { $in: pendingStatuses }, ...pastCutoff },
    {
      $set: {
        status: 'expired',
        reason: 'cache_expired_before_run',
        updatedAt: now,
        expireAt: retentionExpiry(now),
      },
    },
  )
  // Running rows with an active lease are left alone so in-flight compactions can finish cleanly.
  const expiredRunning = await idleCompactions().updateMany(
    {
      status: 'running',
      claimLeaseUntil: { $lte: now },
      ...pastCutoff,
    },
    {
      $set: {
        status: 'expired',
        reason: 'cache_expired_before_run',
        updatedAt: now,
        expireAt: retentionExpiry(now),
      },
    },
  )
  // A worker whose lease expired while still warm is marked failed (never re-claimed) to avoid
  // double-compacting a session whose first `/compact` may already have reached the provider.
  const lostRunning = await idleCompactions().updateMany(
    {
      status: 'running',
      claimLeaseUntil: { $lte: now },
      deadlineAt: { $gt: now },
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: 'failed',
        reason: 'worker_lost',
        error: 'worker_lease_expired',
        updatedAt: now,
        expireAt: retentionExpiry(now),
      },
    },
  )

  return expiredPending.modifiedCount + expiredRunning.modifiedCount + lostRunning.modifiedCount
}

export async function claimNextDueCompaction(
  now: Date,
  workerId: string,
  leaseMs: number,
): Promise<IdleCompactionIntent | null> {
  return await idleCompactions().findOneAndUpdate(
    {
      status: { $in: pendingStatuses },
      compactAt: { $lte: now },
      deadlineAt: { $gt: now },
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: 'running',
        claimedAt: now,
        claimLeaseUntil: new Date(now.getTime() + leaseMs),
        workerId,
        updatedAt: now,
      },
    },
    {
      sort: { compactAt: 1 },
      returnDocument: 'after',
    },
  )
}

export async function finishCompaction(
  id: ObjectId,
  workerId: string,
  status: 'completed' | 'skipped' | 'cancelled' | 'failed' | 'expired',
  details: { reason?: string; error?: string },
  now = new Date(),
): Promise<boolean> {
  const set: Record<string, unknown> = {
    status,
    updatedAt: now,
    expireAt: retentionExpiry(now),
  }

  if (details.reason !== undefined) set.reason = details.reason
  if (details.error !== undefined) set.error = details.error
  const result = await idleCompactions().updateOne(
    { _id: id, status: 'running', workerId },
    { $set: set },
  )

  return result.modifiedCount > 0
}
