import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import {
  extractRetryAfterMs,
  hasHttp429Status,
  isDefinitiveSlackApiRefusal,
  isTransientMongoError,
} from './slack-decision-errors'
import {
  MAX_RETRY_ATTEMPTS,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  jobCasFilter,
  resolveRetryCollection,
  shouldRetryCardUpdateError,
} from './slack-decision-retry-store'

import type { RetryCollection, SlackDecisionReconcileJob } from './slack-decision-retry-store'

export const MAX_CURSOR_RESETS = 2
const MAX_SCHEDULE_WRITE_ATTEMPTS = 3

export function isRetryableReconcileError(error: unknown, isPublishIntent = false): boolean {
  return (
    shouldRetryCardUpdateError(error) ||
    (error instanceof AppError && error.code === 'slack_reconcile_db_error') ||
    (isPublishIntent && hasHttp429Status(error)) ||
    (isPublishIntent &&
      error instanceof AppError &&
      error.code === 'slack_api_error' &&
      !isDefinitiveSlackApiRefusal(error))
  )
}

export type RetryScheduleOptions = {
  /** Defers without incrementing `attempts` or dropping (used on lock-acquisition failures). */
  deferOnly?: boolean
  resetAttempts?: boolean
  retryAfterMs?: number
  /** Persists (`string`) or clears (`null`) `publishLookupCursor` atomically with scheduling. */
  nextCursor?: string | null
  /** True when `invalid_cursor` triggers a bounded page-1 reset with its own budget. */
  cursorReset?: boolean
}

export const scheduleCasFilter = (job: SlackDecisionReconcileJob): Record<string, unknown> => ({
  ...jobCasFilter(job),
  attempts: job.attempts,
  nextAttemptAt: job.nextAttemptAt,
  publishLookupCursor: job.publishLookupCursor ?? { $exists: false },
  cursorResetCount: job.cursorResetCount ?? { $exists: false },
})

export async function loadLiveReconcileJob(
  col: RetryCollection,
  job: SlackDecisionReconcileJob,
): Promise<SlackDecisionReconcileJob | null> {
  const filter = jobCasFilter(job)

  if (col.findOne) return await col.findOne(filter)
  const [live] = await col.find(filter, { limit: 1 }).toArray()

  return live ?? null
}

export const isJobDeferred = (job: SlackDecisionReconcileJob, effectiveNowMs: number): boolean =>
  job.nextAttemptAt.getTime() > effectiveNowMs

export async function clearPublishLookupCursor(
  col: RetryCollection,
  liveJob: SlackDecisionReconcileJob,
): Promise<'cleared' | 'cas_miss' | 'db_error'> {
  try {
    const res = (await col.updateOne(scheduleCasFilter(liveJob), {
      $unset: { publishLookupCursor: '' },
      $set: { updatedAt: new Date() },
    })) as { matchedCount?: number } | undefined

    return res?.matchedCount === 0 ? 'cas_miss' : 'cleared'
  } catch (error) {
    logError('slack.decision.publish_lookup_cursor_clear_error', error, {
      request_id: liveJob.requestId,
      session_id: liveJob.sessionId,
    })

    return 'db_error'
  }
}

type ComputedSchedule =
  | { drop: true }
  | {
      drop: false
      attempts: number
      delayMs: number
      cursorResetCount?: number
      cursorOp?: 'set' | 'unset'
      nextCursor?: string
    }

function resolveCursorOp(nextCursor: string | null | undefined): 'set' | 'unset' | undefined {
  if (nextCursor === null) return 'unset'
  if (nextCursor) return 'set'
}

function computeNextSchedule(
  baseJob: SlackDecisionReconcileJob,
  opts: RetryScheduleOptions,
): ComputedSchedule {
  const withRetryAfter = (baseMs: number) =>
    opts.retryAfterMs !== undefined ? Math.max(baseMs, opts.retryAfterMs) : baseMs

  if (opts.deferOnly) {
    return {
      drop: false,
      attempts: baseJob.attempts,
      delayMs: withRetryAfter(RETRY_BASE_DELAY_MS),
    }
  }
  if (opts.cursorReset) {
    const prevResets = baseJob.cursorResetCount ?? 0

    // Monotonic reset cap: once exhausted, any further invalid_cursor is immediately terminal.
    if (prevResets >= MAX_CURSOR_RESETS) return { drop: true }

    return {
      drop: false,
      attempts: Math.min(baseJob.attempts, MAX_RETRY_ATTEMPTS - 1),
      delayMs: withRetryAfter(RETRY_BASE_DELAY_MS),
      cursorResetCount: prevResets + 1,
      cursorOp: 'unset',
    }
  }

  const cursorOp = resolveCursorOp(opts.nextCursor)

  if (opts.resetAttempts) {
    return {
      drop: false,
      attempts: 0,
      delayMs: withRetryAfter(RETRY_BASE_DELAY_MS),
      cursorOp,
      nextCursor: opts.nextCursor ?? undefined,
    }
  }

  const nextAttempts = baseJob.attempts + 1

  if (nextAttempts >= MAX_RETRY_ATTEMPTS) return { drop: true }
  const defaultBackoffMs = Math.min(RETRY_BASE_DELAY_MS * 2 ** nextAttempts, RETRY_MAX_DELAY_MS)

  return {
    drop: false,
    attempts: nextAttempts,
    delayMs: withRetryAfter(defaultBackoffMs),
    cursorOp,
    nextCursor: opts.nextCursor ?? undefined,
  }
}

function buildScheduleUpdate(plan: Exclude<ComputedSchedule, { drop: true }>, nextAt: Date) {
  const setFields: Record<string, unknown> = {
    attempts: plan.attempts,
    nextAttemptAt: nextAt,
    updatedAt: new Date(),
    ...(plan.cursorResetCount !== undefined ? { cursorResetCount: plan.cursorResetCount } : {}),
    ...(plan.cursorOp === 'set' && plan.nextCursor ? { publishLookupCursor: plan.nextCursor } : {}),
  }

  return plan.cursorOp === 'unset'
    ? { $set: setFields, $unset: { publishLookupCursor: '' } }
    : { $set: setFields }
}

/**
 * Atomically updates (or exhausts/drops) a retry job's schedule under CAS on its live
 * scheduling state, with bounded retries on transient MongoDB conflicts (`WriteConflict 112`).
 */
export async function persistRetrySchedule(
  col: RetryCollection,
  baseJob: SlackDecisionReconcileJob,
  opts: RetryScheduleOptions,
  effectiveNowMs: number,
): Promise<void> {
  let current = baseJob

  for (let attempt = 0; attempt < MAX_SCHEDULE_WRITE_ATTEMPTS; attempt += 1) {
    try {
      if (attempt > 0) {
        const refreshed = await loadLiveReconcileJob(col, baseJob)

        if (!refreshed) return
        current = refreshed
      }
      const casFilter = scheduleCasFilter(current)
      const plan = computeNextSchedule(current, opts)

      if (plan.drop) {
        await col.deleteOne(casFilter)

        return
      }
      await col.updateOne(
        casFilter,
        buildScheduleUpdate(plan, new Date(effectiveNowMs + plan.delayMs)),
      )

      return
    } catch (error) {
      if (isTransientMongoError(error) && attempt + 1 < MAX_SCHEDULE_WRITE_ATTEMPTS) continue
      logError('slack.decision.reconcile_schedule_error', error, {
        request_id: baseJob.requestId,
        session_id: baseJob.sessionId,
      })

      return
    }
  }
}

/** Extends `publish_intent.nextAttemptAt` when initial `chat.postMessage` returns `Retry-After`. */
export async function bumpPublishIntentDelay(intentId: string, delayMs: number): Promise<void> {
  const resolved = resolveRetryCollection()

  if (!resolved) return
  const targetAt = new Date(Date.now() + delayMs)

  for (let attempt = 0; attempt < MAX_SCHEDULE_WRITE_ATTEMPTS; attempt += 1) {
    try {
      const live = resolved.col.findOne
        ? await resolved.col.findOne({ _id: intentId })
        : (await resolved.col.find({ _id: intentId }, { limit: 1 }).toArray())[0]

      if (!live || live.nextAttemptAt.getTime() >= targetAt.getTime()) return
      await resolved.col.updateOne(scheduleCasFilter(live), {
        $set: { nextAttemptAt: targetAt, updatedAt: new Date() },
      })

      return
    } catch (error) {
      if (isTransientMongoError(error) && attempt + 1 < MAX_SCHEDULE_WRITE_ATTEMPTS) continue
      logError('slack.decision.publish_intent_delay_bump_error', error, { intent_id: intentId })

      return
    }
  }
}

export async function runWithLiveJobSchedule<T extends { action: string }>(args: {
  col: RetryCollection
  job: SlackDecisionReconcileJob
  sweepNow: Date
  isPublishIntent: boolean
  run: (liveJob: SlackDecisionReconcileJob, nowMs: () => number) => Promise<T>
}): Promise<T | { action: 'stale' } | { action: 'deferred' } | { action: 'scheduled' }> {
  const { col, job, sweepNow, isPublishIntent, run } = args
  const liveJob = await loadLiveReconcileJob(col, job)

  if (!liveJob) return { action: 'stale' }
  const nowMs = () => Math.max(sweepNow.getTime(), Date.now())

  if (isJobDeferred(liveJob, nowMs())) return { action: 'deferred' }
  try {
    return await run(liveJob, nowMs)
  } catch (error) {
    const retryable = isRetryableReconcileError(error, isPublishIntent)

    logError('slack.decision.reconcile_retry_error', error, {
      request_id: liveJob.requestId,
      slack_workspace_id: liveJob.ref.workspaceId,
      slack_channel_id: liveJob.ref.channel,
      retryable,
    })
    if (!retryable) {
      // Non-retryable refusal drops strictly while holding the lock + CAS.
      await col.deleteOne(scheduleCasFilter(liveJob))

      return { action: 'scheduled' }
    }
    await persistRetrySchedule(col, liveJob, { retryAfterMs: extractRetryAfterMs(error) }, nowMs())

    return { action: 'scheduled' }
  }
}
