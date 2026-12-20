import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { resolveVerifiedBotForTarget } from './slack-decision-bot-access'
import { extractRetryAfterMs } from './slack-decision-errors'
import { executePublishIntentJob } from './slack-decision-publish-intent'
import {
  hasMatchingOrphanThreadBinding,
  isOrphanRetryJob,
  loadConversationForJob,
  persistOrphanClosedRef,
  persistOrphanOpenRef,
  resolveAuthoritativePayload,
} from './slack-decision-retry-payload'
import {
  isRetryableReconcileError,
  persistRetrySchedule,
  runWithLiveJobSchedule,
} from './slack-decision-retry-schedule'
import {
  ensureRetryIndexes,
  jobCasFilter,
  resolveRetryCollection,
} from './slack-decision-retry-store'
import {
  noteCardProgress,
  runSerializedForRequestAndCard,
  slackCardKey,
} from './slack-decision-sync'

import type { AttachOrphanOpenPayload, UpdatePayload } from './slack-decision-retry-payload'
import type { RetryCollection, SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { SlackCardLeaseGuard } from './slack-decision-sync'

export { enqueueSlackDecisionReconcileRetry, reconcileJobId } from './slack-decision-retry-store'
export type { SlackDecisionReconcileJob } from './slack-decision-retry-store'

const SWEEP_INTERVAL_MS = 5_000
const SWEEP_BATCH_SIZE = 25

type JobExecutionOutcome =
  | { action: 'drop' }
  | { action: 'stale' }
  | { action: 'deferred' }
  | { action: 'scheduled' }
  | { action: 'retry'; retryAfterMs?: number }
  | { action: 'sent'; payload: UpdatePayload }

async function attachOrphanRefIfNeeded(
  job: SlackDecisionReconcileJob,
  resolved: AttachOrphanOpenPayload | UpdatePayload,
  lease: SlackCardLeaseGuard,
): Promise<'ready' | 'retry' | 're_resolve'> {
  if (resolved.kind === 'attach_orphan_open') {
    if (!(await lease.verifyLease()) || lease.isLost()) return 'retry'
    await persistOrphanOpenRef(job, resolved.open.revision ?? 0)

    return 're_resolve'
  }
  if (resolved.attachClosedOrphan) {
    if (!(await lease.verifyLease()) || lease.isLost()) return 'retry'
    await persistOrphanClosedRef(job)

    return 're_resolve'
  }

  return 'ready'
}

async function resolveAndAttachUnderLock(
  job: SlackDecisionReconcileJob,
  lease: SlackCardLeaseGuard,
): Promise<
  | { action: 'drop' }
  | { action: 'retry' }
  | { action: 'ready'; botToken: string; payload: UpdatePayload }
> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const resolved = await resolveAuthoritativePayload(job)

    if (resolved.kind === 'drop') return { action: 'drop' }
    const bot = await resolveVerifiedBotForTarget({
      workspaceId: job.ref.workspaceId,
      channel: job.ref.channel,
      teamId: resolved.effectiveTeamId,
      conversationTeamId: resolved.conversationTeamId,
    })

    if (!bot?.botToken) {
      logEvent('warn', 'slack.decision.reconcile_retry_access_revoked', {
        request_id: job.requestId,
        slack_workspace_id: job.ref.workspaceId,
        slack_channel_id: job.ref.channel,
        team_id: resolved.effectiveTeamId,
      })

      return { action: 'drop' }
    }
    if (isOrphanRetryJob(job)) {
      const bound = await hasMatchingOrphanThreadBinding(job, resolved.effectiveTeamId)

      if (!bound) {
        logEvent('warn', 'slack.decision.orphan_retry_binding_mismatch', {
          session_id: job.sessionId,
          request_id: job.requestId,
          slack_workspace_id: job.ref.workspaceId,
          slack_channel_id: job.ref.channel,
          slack_thread_ts: job.ref.threadTs,
          team_id: resolved.effectiveTeamId,
        })

        return { action: 'drop' }
      }
    }
    const status = await attachOrphanRefIfNeeded(job, resolved, lease)

    if (status === 'retry') return { action: 'retry' }
    // Always re-read live MongoDB state after any attach before sending chat.update so a
    // concurrent reopen or close right after $addToSet/$push never renders a stale card.
    if (status === 're_resolve' || resolved.kind !== 'update') continue

    return { action: 'ready', botToken: bot.botToken, payload: resolved }
  }

  return { action: 'retry' }
}

async function runCardUpdateUnderLock(
  liveJob: SlackDecisionReconcileJob,
  lease: SlackCardLeaseGuard,
): Promise<{ action: 'drop' } | { action: 'retry' } | { action: 'sent'; payload: UpdatePayload }> {
  const prepared = await resolveAndAttachUnderLock(liveJob, lease)

  if (prepared.action !== 'ready') return prepared
  if (!(await lease.verifyLease()) || lease.isLost()) return { action: 'retry' }
  if ((await loadConversationForJob(liveJob.sessionId))?.userId !== liveJob.ownerUserId) {
    return { action: 'drop' }
  }
  try {
    await updateSlackMessage({
      token: prepared.botToken,
      channel: liveJob.ref.channel,
      ts: liveJob.ref.ts,
      text: prepared.payload.text,
      blocks: prepared.payload.blocks,
      signal: lease.signal,
    })
  } catch (error) {
    if (lease.isLost()) return { action: 'retry' }
    throw error
  }
  if (lease.isLost()) return { action: 'retry' }

  return { action: 'sent', payload: prepared.payload }
}

async function executeLockedReconcileJob(
  col: RetryCollection,
  key: string,
  job: SlackDecisionReconcileJob,
  sweepNow: Date,
): Promise<JobExecutionOutcome> {
  return runSerializedForRequestAndCard(job.sessionId, job.requestId, key, (lease) =>
    runWithLiveJobSchedule({
      col,
      job,
      sweepNow,
      isPublishIntent: false,
      run: async (liveJob, nowMs) => {
        const result = await runCardUpdateUnderLock(liveJob, lease)

        if (result.action !== 'retry') return result
        await persistRetrySchedule(col, liveJob, {}, nowMs())

        return { action: 'scheduled' as const }
      },
    }),
  )
}

async function runSingleReconcileJob(
  col: RetryCollection,
  job: SlackDecisionReconcileJob,
  sweepNow: Date,
): Promise<boolean> {
  const key = slackCardKey(job.ref)
  const casFilter = jobCasFilter(job)
  let retryAfterMs: number | undefined

  try {
    const outcome =
      job.kind === 'publish_intent'
        ? await executePublishIntentJob(col, job, sweepNow)
        : await executeLockedReconcileJob(col, key, job, sweepNow)

    if (
      outcome.action === 'stale' ||
      outcome.action === 'deferred' ||
      outcome.action === 'scheduled'
    ) {
      return false
    }
    if (outcome.action === 'drop') {
      const del = (await col.deleteOne(casFilter)) as { deletedCount?: number } | undefined

      return del?.deletedCount !== 0
    }
    if (outcome.action === 'sent') {
      const del = (await col.deleteOne(casFilter)) as { deletedCount?: number } | undefined

      // A newer enqueue stamped a fresh enqueueToken while this sweep ran: leave it intact.
      if (del?.deletedCount === 0) return false
      noteCardProgress(
        key,
        outcome.payload.closed
          ? { closed: true }
          : { closed: false, revision: outcome.payload.revision },
      )

      return true
    }
    retryAfterMs = outcome.retryAfterMs
  } catch (error) {
    const retryable = isRetryableReconcileError(error, job.kind === 'publish_intent')

    logError('slack.decision.reconcile_retry_error', error, {
      request_id: job.requestId,
      slack_workspace_id: job.ref.workspaceId,
      slack_channel_id: job.ref.channel,
      retryable,
    })
    if (!retryable) return false
    retryAfterMs = extractRetryAfterMs(error)
  }
  // Errors escaping outside the lock (e.g. lock acquisition WriteConflict/timeout) only defer
  // without burning `attempts` or dropping another replica's active job.
  await persistRetrySchedule(
    col,
    job,
    { deferOnly: true, retryAfterMs },
    Math.max(sweepNow.getTime(), Date.now()),
  )

  return false
}

/** Processes due durable reconciliation retry jobs; returns count of cards settled. */
export async function processDueSlackDecisionReconcileRetries(
  now = new Date(),
  limit = SWEEP_BATCH_SIZE,
): Promise<number> {
  const resolved = resolveRetryCollection()

  if (!resolved) return 0
  const { col, canIndex } = resolved

  await ensureRetryIndexes(col, canIndex)
  const jobs = await col
    .find({ nextAttemptAt: { $lte: now } }, { sort: { nextAttemptAt: 1 }, limit })
    .toArray()
  let settledCount = 0

  for (const job of jobs) {
    if (isShuttingDown()) break
    if (await runSingleReconcileJob(col, job, now)) settledCount += 1
  }

  return settledCount
}

/** Runs durable Slack decision card reconciliation retries on a background interval. */
export function startSlackDecisionReconcileSweep(
  intervalMs = SWEEP_INTERVAL_MS,
): () => Promise<void> {
  let stopped = false
  let activeSweep: Promise<void> | null = null
  const sweep = () => {
    if (stopped || activeSweep || isShuttingDown()) return
    const current = processDueSlackDecisionReconcileRetries()
      .catch((error: unknown) => {
        logError('slack.decision.reconcile_sweep_failed', error)
      })
      .then(() => {
        if (activeSweep === current) activeSweep = null
      })

    activeSweep = current
  }
  const timer = setInterval(sweep, intervalMs)

  if (typeof timer === 'object' && 'unref' in timer) timer.unref()

  return async () => {
    stopped = true
    clearInterval(timer)
    if (activeSweep) await activeSweep
  }
}
