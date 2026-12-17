import { randomUUID } from 'node:crypto'

import { fetchSlackThreadReplies, postSlackMessage } from '@/lib/slack/api'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  buildPublishCorrelationBlockId,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import { matchesRecordedSlackMessage } from './slack-decision-format'
import { reconcileOrphanedPost } from './slack-decision-refresh'
import {
  hasMatchingOrphanThreadBinding,
  loadConversationForJob,
  persistOrphanOpenRef,
} from './slack-decision-retry-payload'
import { enqueueSlackDecisionReconcileRetry, reconcileJobId } from './slack-decision-retry-store'
import {
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForSessionAndRequest,
  slackCardKey,
} from './slack-decision-sync'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

type ThreadTarget = {
  slackWorkspaceId: string
  slackChannelId: string
  slackThreadTs: string
  teamId: string
}

export const PUBLISH_INTENT_DELAY_MS = 15_000
const REPLIES_OLDEST_SKEW_SEC = 5

export type PublishIntentOutcome = { action: 'drop' } | { action: 'retry' }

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
}): Promise<{ correlationId: string; intentId: string }> {
  const correlationId = randomUUID()
  const intentRef = publishIntentRef(args.thread, correlationId)
  const sensitive = isSensitiveSecretRequest(args.request)

  await enqueueSlackDecisionReconcileRetry({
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

  return { correlationId, intentId: reconcileJobId(intentRef, args.request.id) }
}

export function findPostedMessageByCorrelationId(
  messages: readonly Record<string, unknown>[],
  correlationId: string,
): string | null {
  const expected = buildPublishCorrelationBlockId(correlationId)
  const hit = messages.find(
    (msg) =>
      typeof msg.ts === 'string' &&
      msg.ts.length > 0 &&
      Array.isArray(msg.blocks) &&
      msg.blocks.some(
        (b) =>
          typeof b === 'object' &&
          b !== null &&
          (b as { block_id?: unknown }).block_id === expected,
      ),
  )

  return typeof hit?.ts === 'string' ? hit.ts : null
}

const buildFallbackRequest = (job: SlackDecisionReconcileJob): DecisionCardRequest => ({
  id: job.requestId,
  category: job.sensitive ? 'credential' : 'approval',
  question: job.question ?? '',
  askedAt: job.publishStartedAt ?? new Date(),
  status: 'open',
  revision: job.publishRevision ?? 0,
})

const orphanRefInput = (job: SlackDecisionReconcileJob, ref: SlackDecisionMessageRef) => ({
  sessionId: job.sessionId,
  ownerUserId: job.ownerUserId,
  requestId: job.requestId,
  ref,
})

const handOffOrphan = (
  job: SlackDecisionReconcileJob,
  teamId: string | undefined,
  request: DecisionCardRequest,
  ref: SlackDecisionMessageRef,
) =>
  reconcileOrphanedPost({
    sessionId: job.sessionId,
    ownerUserId: job.ownerUserId,
    teamId: teamId ?? '',
    request,
    ref,
    allowRefreshOpen: true,
  })

async function tryFastAttachOpenRef(
  job: SlackDecisionReconcileJob,
  lease: SlackCardLeaseGuard,
  realRef: SlackDecisionMessageRef,
  open: DecisionCardRequest & { slackMessages?: SlackDecisionMessageRef[] },
): Promise<'done' | 'retry' | 'reconcile'> {
  const rev = open.revision ?? 0

  if (matchesRecordedSlackMessage(open.slackMessages, realRef)) {
    noteCardProgress(slackCardKey(realRef), { closed: false, revision: rev })

    return 'done'
  }
  if (!(await lease.verifyLease()) || lease.isLost()) return 'retry'
  if (!(await persistOrphanOpenRef(orphanRefInput(job, realRef), rev))) return 'reconcile'
  const after = await loadConversationForJob(job.sessionId)
  const stillOpen =
    after &&
    !after.archivedAt &&
    !after.closedInputRequests?.some((entry) => entry.id === job.requestId) &&
    after.inputRequests?.some((entry) => entry.id === job.requestId)

  if (!stillOpen) return 'reconcile'
  noteCardProgress(slackCardKey(realRef), { closed: false, revision: rev })

  return 'done'
}

async function reconcileMatchedPost(args: {
  job: SlackDecisionReconcileJob
  lease: SlackCardLeaseGuard
  realRef: SlackDecisionMessageRef
  effectiveTeamId: string | undefined
  open: (DecisionCardRequest & { slackMessages?: SlackDecisionMessageRef[] }) | undefined
}): Promise<PublishIntentOutcome> {
  const { job, lease, realRef, effectiveTeamId, open } = args

  if (open && (open.revision ?? 0) === (job.publishRevision ?? 0)) {
    const fast = await tryFastAttachOpenRef(job, lease, realRef, open)

    if (fast === 'done') return { action: 'drop' }
    if (fast === 'retry') return { action: 'retry' }
  }
  await handOffOrphan(job, effectiveTeamId, open ?? buildFallbackRequest(job), realRef)

  return { action: 'drop' }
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
    if (lease.isLost()) return { action: 'retry' }
    throw error
  }
  if (lease.isLost()) return { action: 'retry' }
  if (!posted.ts) return { action: 'drop' }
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

async function loadPublishIntentContext(job: SlackDecisionReconcileJob, threadTs: string) {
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
  const oldest = job.publishStartedAt
    ? String(
        Math.max(0, Math.floor(job.publishStartedAt.getTime() / 1000) - REPLIES_OLDEST_SKEW_SEC),
      )
    : undefined
  const replies = await fetchSlackThreadReplies({
    token: bot.botToken,
    channel: job.ref.channel,
    threadTs,
    oldest,
  })
  const closed = fresh.closedInputRequests?.find((entry) => entry.id === job.requestId)
  const open =
    !fresh.archivedAt && !closed
      ? fresh.inputRequests?.find((entry) => entry.id === job.requestId)
      : undefined

  return { botToken: bot.botToken, effectiveTeamId, replies, open }
}

/** Resolves an uncertain initial Slack publish via thread reply lookup before any repost. */
export async function executePublishIntentJob(
  job: SlackDecisionReconcileJob,
): Promise<PublishIntentOutcome> {
  if (!job.sessionId || !job.ownerUserId || !job.correlationId || !job.ref.threadTs) {
    return { action: 'drop' }
  }
  const { correlationId } = job
  const threadTs = job.ref.threadTs

  return runSerializedForSessionAndRequest(job.sessionId, job.requestId, async (lease) => {
    const ctx = await loadPublishIntentContext(job, threadTs)

    if (!ctx) return { action: 'drop' }
    const matchedTs = findPostedMessageByCorrelationId(ctx.replies.messages, correlationId)

    if (matchedTs) {
      return reconcileMatchedPost({
        job,
        lease,
        realRef: { ...job.ref, ts: matchedTs, threadTs, teamId: ctx.effectiveTeamId },
        effectiveTeamId: ctx.effectiveTeamId,
        open: ctx.open,
      })
    }
    if (ctx.replies.hasMore) return { action: 'retry' }
    if (!ctx.open || (ctx.open.slackMessages?.length ?? 0) > 0) return { action: 'drop' }

    return repostMissingOpenCard({ ...ctx, job, lease, correlationId, open: ctx.open })
  })
}
