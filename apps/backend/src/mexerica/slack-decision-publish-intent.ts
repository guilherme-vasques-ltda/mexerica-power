import { randomUUID } from 'node:crypto'

import { postSlackMessage } from '@/lib/slack/api'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import { resolveVerifiedBotForTarget } from './slack-decision-bot-access'
import { extractRetryAfterMs, isDefinitiveSlackApiRefusal } from './slack-decision-errors'
import {
  handOffOrphan,
  lookupPublishCorrelationInThread,
  orphanRefInput,
  reconcileMatchedPost,
} from './slack-decision-publish-lookup'
import {
  hasMatchingOrphanThreadBinding,
  loadConversationForJob,
  persistOrphanOpenRef,
} from './slack-decision-retry-payload'
import {
  loadLiveReconcileJob,
  persistRetrySchedule,
  runWithLiveJobSchedule,
} from './slack-decision-retry-schedule'
import { enqueueSlackDecisionReconcileRetry, reconcileJobId } from './slack-decision-retry-store'
import {
  noteCardProgress,
  runSerializedForSessionAndRequest,
  slackCardKey,
} from './slack-decision-sync'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { RetryCollection, SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export { findPostedMessageByCorrelationId } from './slack-decision-publish-lookup'

type ThreadTarget = {
  slackWorkspaceId: string
  slackChannelId: string
  slackThreadTs: string
  teamId: string
}

export const PUBLISH_INTENT_DELAY_MS = 15_000

export type PublishIntentOutcome =
  | { action: 'drop' }
  | { action: 'stale' }
  | { action: 'deferred' }
  | { action: 'scheduled' }
  | { action: 'retry'; retryAfterMs?: number }

export const publishIntentRef = (
  thread: ThreadTarget,
  correlationId: string,
): SlackDecisionMessageRef => ({
  workspaceId: thread.slackWorkspaceId,
  channel: thread.slackChannelId,
  ts: `pending:${correlationId}`,
  threadTs: thread.slackThreadTs,
  teamId: thread.teamId,
})

/** Persists a durable publish intent in the outbox BEFORE `chat.postMessage`. */
export async function enqueuePublishIntent(args: {
  sessionId: string
  ownerUserId: string
  request: DecisionCardRequest
  thread: ThreadTarget
}): Promise<{ correlationId: string; intentId: string; persisted: boolean }> {
  const correlationId = randomUUID()
  const intentRef = publishIntentRef(args.thread, correlationId)
  const sensitive = isSensitiveSecretRequest(args.request)
  const persisted = await enqueueSlackDecisionReconcileRetry({
    requestId: args.request.id,
    sessionId: args.sessionId,
    ownerUserId: args.ownerUserId,
    teamId: args.thread.teamId,
    question: sensitive ? undefined : args.request.question,
    sensitive,
    kind: 'publish_intent',
    ref: intentRef,
    correlationId,
    publishStartedAt: new Date(),
    publishRevision: args.request.revision ?? 0,
    delayMs: PUBLISH_INTENT_DELAY_MS,
  })

  return { correlationId, intentId: reconcileJobId(intentRef, args.request.id), persisted }
}

async function repostMissingOpenCard(args: {
  job: SlackDecisionReconcileJob
  lease: SlackCardLeaseGuard
  botToken: string
  effectiveTeamId: string | undefined
  correlationId: string
  open: DecisionCardRequest
}): Promise<PublishIntentOutcome> {
  const { job, lease, botToken, effectiveTeamId, correlationId, open } = args

  if (!(await lease.verifyLease()) || lease.isLost()) return { action: 'retry' }
  let posted: Awaited<ReturnType<typeof postSlackMessage>>

  try {
    posted = await postSlackMessage({
      token: botToken,
      channel: job.ref.channel,
      threadTs: job.ref.threadTs,
      text: buildDecisionFallbackText(open),
      blocks: buildDecisionCardBlocks({
        sessionId: job.sessionId,
        teamId: effectiveTeamId,
        request: open,
        correlationId,
      }),
      signal: lease.signal,
    })
  } catch (error) {
    if (lease.isLost() || !isDefinitiveSlackApiRefusal(error)) {
      return { action: 'retry', retryAfterMs: extractRetryAfterMs(error) }
    }
    throw error
  }
  if (lease.isLost() || !posted.ts) return { action: 'retry' }
  const realRef: SlackDecisionMessageRef = {
    workspaceId: job.ref.workspaceId,
    channel: job.ref.channel,
    ts: posted.ts,
    threadTs: job.ref.threadTs,
    teamId: effectiveTeamId,
  }
  const revision = open.revision ?? 0

  if (await persistOrphanOpenRef(orphanRefInput(job, realRef), revision)) {
    noteCardProgress(slackCardKey(realRef), { closed: false, revision })

    return { action: 'drop' }
  }
  await handOffOrphan(job, effectiveTeamId, open, realRef)

  return { action: 'drop' }
}

async function loadPublishIntentContext(job: SlackDecisionReconcileJob) {
  const fresh = await loadConversationForJob(job.sessionId)

  if (fresh?.userId !== job.ownerUserId) return null
  const effectiveTeamId = job.ref.teamId ?? job.teamId ?? fresh.teamId
  const bot = await resolveVerifiedBotForTarget({
    workspaceId: job.ref.workspaceId,
    channel: job.ref.channel,
    teamId: effectiveTeamId,
    conversationTeamId: fresh.teamId ?? job.teamId,
  })

  if (!bot?.botToken) return null
  if (!(await hasMatchingOrphanThreadBinding(job, effectiveTeamId))) return null
  const closed = fresh.closedInputRequests?.find((entry) => entry.id === job.requestId)
  const open =
    !fresh.archivedAt && !closed
      ? fresh.inputRequests?.find((entry) => entry.id === job.requestId)
      : undefined

  return { botToken: bot.botToken, effectiveTeamId, open }
}

async function runExhaustedRepost(args: {
  col: RetryCollection
  liveJob: SlackDecisionReconcileJob
  lease: SlackCardLeaseGuard
  correlationId: string
  sweepNow: Date
}): Promise<PublishIntentOutcome> {
  const { col, liveJob, lease, correlationId, sweepNow } = args
  const liveAfterLookup = await loadLiveReconcileJob(col, liveJob)

  if (!liveAfterLookup) return { action: 'stale' }
  const freshCtx = await loadPublishIntentContext(liveAfterLookup)

  if (!freshCtx?.open || (freshCtx.open.slackMessages?.length ?? 0) > 0) return { action: 'drop' }
  const repost = await repostMissingOpenCard({
    ...freshCtx,
    job: liveAfterLookup,
    lease,
    correlationId,
    open: freshCtx.open,
  })

  if (repost.action === 'retry') {
    await persistRetrySchedule(
      col,
      liveAfterLookup,
      { retryAfterMs: repost.retryAfterMs },
      Math.max(sweepNow.getTime(), Date.now()),
    )

    return { action: 'scheduled' }
  }

  return repost
}

async function runPublishIntentUnderLock(args: {
  col: RetryCollection
  liveJob: SlackDecisionReconcileJob
  lease: SlackCardLeaseGuard
  threadTs: string
  correlationId: string
  sweepNow: Date
}): Promise<PublishIntentOutcome> {
  const { col, liveJob, lease, threadTs, correlationId, sweepNow } = args
  const nowMs = () => Math.max(sweepNow.getTime(), Date.now())
  const ctx = await loadPublishIntentContext(liveJob)

  if (!ctx) return { action: 'drop' }
  const lookup = await lookupPublishCorrelationInThread({
    col,
    job: liveJob,
    botToken: ctx.botToken,
    threadTs,
    correlationId,
  })

  if (lookup.kind === 'stale') return { action: 'stale' }
  if (lookup.kind === 'cursor_reset') {
    await persistRetrySchedule(
      col,
      liveJob,
      { cursorReset: true, retryAfterMs: lookup.retryAfterMs },
      nowMs(),
    )

    return { action: 'scheduled' }
  }
  if (lookup.kind === 'incomplete') {
    await persistRetrySchedule(
      col,
      liveJob,
      {
        resetAttempts: lookup.cursorAdvanced,
        nextCursor: lookup.nextCursor,
        retryAfterMs: lookup.retryAfterMs,
      },
      nowMs(),
    )

    return { action: 'scheduled' }
  }
  if (lookup.kind === 'found') {
    const matched = await reconcileMatchedPost({
      job: liveJob,
      lease,
      realRef: { ...liveJob.ref, ts: lookup.ts, threadTs, teamId: ctx.effectiveTeamId },
      effectiveTeamId: ctx.effectiveTeamId,
      open: ctx.open,
    })

    if (matched.action === 'retry') {
      await persistRetrySchedule(col, liveJob, {}, nowMs())

      return { action: 'scheduled' }
    }

    return matched
  }

  return runExhaustedRepost({ col, liveJob, lease, correlationId, sweepNow })
}

/** Resolves an uncertain initial Slack publish via thread reply lookup before any repost. */
export async function executePublishIntentJob(
  col: RetryCollection,
  job: SlackDecisionReconcileJob,
  sweepNow: Date,
): Promise<PublishIntentOutcome> {
  if (!job.sessionId || !job.ownerUserId || !job.correlationId || !job.ref.threadTs) {
    return { action: 'drop' }
  }
  const { correlationId } = job
  const threadTs = job.ref.threadTs

  return runSerializedForSessionAndRequest(job.sessionId, job.requestId, (lease) =>
    runWithLiveJobSchedule({
      col,
      job,
      sweepNow,
      isPublishIntent: true,
      run: (liveJob) =>
        runPublishIntentUnderLock({ col, liveJob, lease, threadTs, correlationId, sweepNow }),
    }),
  )
}
