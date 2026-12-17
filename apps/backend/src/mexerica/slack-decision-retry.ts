import { recordInputRequestSlackMessage } from '@/lib/agent/db/pending-decision'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { updateSlackMessage } from '@/lib/slack/api'

import {
  buildOpenJobPayload,
  buildOrphanClosedJobPayload,
  resolveAuthoritativePayload,
} from './slack-decision-retry-payload'
import {
  MAX_RETRY_ATTEMPTS,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  ensureRetryIndexes,
  jobCasFilter,
  resolveRetryCollection,
  shouldRetryCardUpdateError,
} from './slack-decision-retry-store'
import {
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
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
  { action: 'drop' } | { action: 'retry' } | { action: 'sent'; payload: UpdatePayload }

function isRetryableReconcileError(error: unknown): boolean {
  return (
    shouldRetryCardUpdateError(error) ||
    (error instanceof AppError && error.code === 'slack_reconcile_db_error')
  )
}

async function resolveOrphanOpenAttach(
  job: SlackDecisionReconcileJob,
  payload: AttachOrphanOpenPayload,
  lease: SlackCardLeaseGuard,
): Promise<UpdatePayload | 'retry'> {
  const thread = await getSlackAgentThreadBySessionId(job.sessionId)
  const matchesThread =
    thread !== null &&
    thread.slackWorkspaceId === job.ref.workspaceId &&
    thread.slackChannelId === job.ref.channel

  if (!matchesThread) {
    return buildOrphanClosedJobPayload(job, payload.effectiveTeamId, payload.conversationTeamId)
  }
  if (!(await lease.verifyLease()) || lease.isLost()) return 'retry'
  const attached = await recordInputRequestSlackMessage(
    job.sessionId,
    job.ownerUserId,
    job.requestId,
    job.ref,
    payload.open.revision ?? 0,
  )

  if (!attached) return 'retry'

  return buildOpenJobPayload(
    job.sessionId,
    payload.open,
    payload.effectiveTeamId,
    payload.conversationTeamId,
  )
}

async function executeLockedReconcileJob(
  key: string,
  job: SlackDecisionReconcileJob,
): Promise<JobExecutionOutcome> {
  return runSerializedForCard(key, async (lease) => {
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
    let payload: UpdatePayload

    if (resolved.kind === 'attach_orphan_open') {
      const next = await resolveOrphanOpenAttach(job, resolved, lease)

      if (next === 'retry') return { action: 'retry' }
      payload = next
    } else {
      payload = resolved
      if (payload.attachClosedOrphan) {
        await recordInputRequestSlackMessage(
          job.sessionId,
          job.ownerUserId,
          job.requestId,
          job.ref,
          -1,
        ).catch((error: unknown) => {
          logError('slack.decision.orphan_closed_attach_error', error, {
            session_id: job.sessionId,
            request_id: job.requestId,
          })
        })
      }
    }
    if (!(await lease.verifyLease()) || lease.isLost()) return { action: 'retry' }
    try {
      await updateSlackMessage({
        token: bot.botToken,
        channel: job.ref.channel,
        ts: job.ref.ts,
        text: payload.text,
        blocks: payload.blocks,
        signal: lease.signal,
      })
    } catch (error) {
      if (lease.isLost()) return { action: 'retry' }
      throw error
    }
    if (lease.isLost()) return { action: 'retry' }

    return { action: 'sent', payload }
  })
}

async function runSingleReconcileJob(
  col: RetryCollection,
  job: SlackDecisionReconcileJob,
): Promise<boolean> {
  const key = slackCardKey(job.ref)
  const casFilter = jobCasFilter(job)

  try {
    const outcome = await executeLockedReconcileJob(key, job)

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
        outcome.payload.closed ? { closed: true } : { revision: outcome.payload.revision },
      )

      return true
    }
  } catch (error) {
    const retryable = isRetryableReconcileError(error)

    logError('slack.decision.reconcile_retry_error', error, {
      request_id: job.requestId,
      slack_workspace_id: job.ref.workspaceId,
      slack_channel_id: job.ref.channel,
      retryable,
    })
    if (!retryable) {
      await col.deleteOne(casFilter)

      return false
    }
  }
  const nextAttempts = job.attempts + 1

  if (nextAttempts >= MAX_RETRY_ATTEMPTS) {
    await col.deleteOne(casFilter)

    return false
  }
  const backoffMs = Math.min(RETRY_BASE_DELAY_MS * 2 ** nextAttempts, RETRY_MAX_DELAY_MS)

  await col.updateOne(casFilter, {
    $set: {
      attempts: nextAttempts,
      nextAttemptAt: new Date(Date.now() + backoffMs),
      updatedAt: new Date(),
    },
  })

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
    if (await runSingleReconcileJob(col, job)) settledCount += 1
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
