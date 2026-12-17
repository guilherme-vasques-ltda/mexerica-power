import { getConversationBySessionId } from '@/lib/agent/db'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { buildDecisionCardBlocks, buildDecisionFallbackText } from './slack-decision-blocks'
import {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  matchesRecordedSlackMessage,
} from './slack-decision-format'
import { isSlackCardLockError } from './slack-decision-lock'
import {
  MAX_RETRY_ATTEMPTS,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  ensureRetryIndexes,
  resolveRetryCollection,
} from './slack-decision-retry-store'
import {
  isTransientSlackUpdateError,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-sync'

import type { RetryCollection, SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'

export { enqueueSlackDecisionReconcileRetry, reconcileJobId } from './slack-decision-retry-store'
export type { SlackDecisionReconcileJob } from './slack-decision-retry-store'

const SWEEP_INTERVAL_MS = 5_000
const SWEEP_BATCH_SIZE = 25

function buildClosedJobPayload(args: {
  resolution?: DecisionClosureMeta
  outcome?: 'answered' | 'withdrawn' | 'answered_in_chat'
  question?: string
  sensitive?: boolean
  effectiveTeamId?: string
  conversationTeamId?: string
}) {
  const copy = buildResolvedCopy(args)

  return {
    text: copy.fallbackText,
    blocks: buildResolvedDecisionBlocks({
      question: copy.question,
      sensitive: copy.sensitive,
      statusText: copy.statusText,
      chosenOption: copy.chosenOption,
    }),
    effectiveTeamId: args.effectiveTeamId,
    conversationTeamId: args.conversationTeamId,
    closed: true as const,
    revision: undefined as number | undefined,
  }
}

function resolveClosedPayloadFromRecord(
  job: SlackDecisionReconcileJob,
  closed: {
    question: string
    outcome: 'answered' | 'withdrawn' | 'answered_in_chat'
    resolution?: DecisionClosureMeta
  },
  effectiveTeamId: string | undefined,
  conversationTeamId: string | undefined,
) {
  const sensitive =
    job.sensitive ?? closed.resolution?.sensitive ?? job.fallbackResolution?.sensitive

  return buildClosedJobPayload({
    resolution: closed.resolution ?? job.fallbackResolution,
    outcome: closed.outcome,
    question: closed.question || job.question,
    sensitive,
    effectiveTeamId,
    conversationTeamId,
  })
}

function buildOpenJobPayload(
  sessionId: string,
  open: NonNullable<
    Awaited<ReturnType<typeof getConversationBySessionId>>
  >['inputRequests'] extends (infer T)[] | undefined
    ? T
    : never,
  effectiveTeamId: string | undefined,
  conversationTeamId: string | undefined,
) {
  return {
    text: buildDecisionFallbackText(open),
    blocks: buildDecisionCardBlocks({
      sessionId,
      teamId: effectiveTeamId,
      request: open,
    }),
    effectiveTeamId,
    conversationTeamId,
    closed: false as const,
    revision: open.revision ?? 0,
  }
}

async function loadConversationForJob(sessionId?: string) {
  if (!sessionId) return null

  return getConversationBySessionId(sessionId).catch(() => null)
}

function resolveJobTeamContext(
  job: SlackDecisionReconcileJob,
  fresh: Awaited<ReturnType<typeof getConversationBySessionId>>,
) {
  return {
    effectiveTeamId: job.ref.teamId ?? job.teamId ?? fresh?.teamId,
    conversationTeamId: fresh?.teamId ?? job.teamId,
  }
}

async function resolveAuthoritativePayload(job: SlackDecisionReconcileJob) {
  const fresh = await loadConversationForJob(job.sessionId)
  const { effectiveTeamId, conversationTeamId } = resolveJobTeamContext(job, fresh)
  const closed = fresh?.closedInputRequests?.find((entry) => entry.id === job.requestId)

  if (closed) {
    return resolveClosedPayloadFromRecord(job, closed, effectiveTeamId, conversationTeamId)
  }
  const open =
    fresh && !fresh.archivedAt
      ? fresh.inputRequests?.find((entry) => entry.id === job.requestId)
      : undefined

  if (open && job.sessionId && matchesRecordedSlackMessage(open.slackMessages, job.ref)) {
    return buildOpenJobPayload(job.sessionId, open, effectiveTeamId, conversationTeamId)
  }
  if (!job.fallbackResolution) return null

  return buildClosedJobPayload({
    resolution: job.fallbackResolution,
    question: job.question,
    sensitive: job.sensitive ?? job.fallbackResolution.sensitive,
    effectiveTeamId,
    conversationTeamId,
  })
}

async function runSingleReconcileJob(
  col: RetryCollection,
  job: SlackDecisionReconcileJob,
): Promise<boolean> {
  const key = slackCardKey(job.ref)

  try {
    const settled = await runSerializedForCard(key, async (lease) => {
      const payload = await resolveAuthoritativePayload(job)

      if (!payload) return true
      const bot = await resolveVerifiedBotForTarget({
        workspaceId: job.ref.workspaceId,
        channel: job.ref.channel,
        teamId: payload.effectiveTeamId,
        conversationTeamId: payload.conversationTeamId,
      })

      if (!bot?.botToken) {
        logEvent('warn', 'slack.decision.reconcile_retry_access_revoked', {
          request_id: job.requestId,
          slack_workspace_id: job.ref.workspaceId,
          slack_channel_id: job.ref.channel,
          team_id: payload.effectiveTeamId,
        })

        return true
      }
      if (!(await lease.verifyLease())) return false
      await updateSlackMessage({
        token: bot.botToken,
        channel: job.ref.channel,
        ts: job.ref.ts,
        text: payload.text,
        blocks: payload.blocks,
      })
      if (lease.isLost()) return false
      noteCardProgress(key, payload.closed ? { closed: true } : { revision: payload.revision })

      return true
    })

    if (settled) {
      await col.deleteOne({ _id: job._id })

      return true
    }
  } catch (error) {
    const retryable = isSlackCardLockError(error) || isTransientSlackUpdateError(error)

    logError('slack.decision.reconcile_retry_error', error, {
      request_id: job.requestId,
      slack_workspace_id: job.ref.workspaceId,
      slack_channel_id: job.ref.channel,
      retryable,
    })
    if (!retryable) {
      await col.deleteOne({ _id: job._id })

      return false
    }
  }
  const nextAttempts = job.attempts + 1

  if (nextAttempts >= MAX_RETRY_ATTEMPTS) {
    await col.deleteOne({ _id: job._id })

    return false
  }
  const backoffMs = Math.min(RETRY_BASE_DELAY_MS * 2 ** nextAttempts, RETRY_MAX_DELAY_MS)

  await col.updateOne(
    { _id: job._id },
    {
      $set: {
        attempts: nextAttempts,
        nextAttemptAt: new Date(Date.now() + backoffMs),
        updatedAt: new Date(),
      },
    },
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
    if (await runSingleReconcileJob(col, job)) settledCount += 1
  }

  return settledCount
}

/** Runs durable Slack decision card reconciliation retries on a background interval. */
export function startSlackDecisionReconcileSweep(): () => void {
  let activeSweep: Promise<void> | null = null
  const sweep = () => {
    if (activeSweep || isShuttingDown()) return
    activeSweep = processDueSlackDecisionReconcileRetries()
      .catch((error: unknown) => {
        logError('slack.decision.reconcile_sweep_failed', error)
      })
      .then(() => {
        activeSweep = null
      })
  }
  const timer = setInterval(sweep, SWEEP_INTERVAL_MS)

  if (typeof timer === 'object' && 'unref' in timer) timer.unref()

  return () => {
    clearInterval(timer)
  }
}
