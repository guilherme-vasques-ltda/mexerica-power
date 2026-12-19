import { getConversationBySessionId } from '@/lib/agent/db'
import {
  recordClosedInputRequestSlackMessage,
  recordInputRequestSlackMessage,
} from '@/lib/agent/db/pending-decision'
import { AppError } from '@/lib/errors'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'

import { buildDecisionCardBlocks, buildDecisionFallbackText } from './slack-decision-blocks'
import {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  matchesRecordedSlackMessage,
} from './slack-decision-format'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

type ClosedOutcome = 'answered' | 'withdrawn' | 'answered_in_chat'
export type OrphanClosedRecord = {
  question?: string
  outcome?: ClosedOutcome
  resolution?: DecisionClosureMeta
  slackMessages?: SlackDecisionMessageRef[]
}
type OpenInputRequest = NonNullable<
  Awaited<ReturnType<typeof getConversationBySessionId>>
>['inputRequests'] extends (infer T)[] | undefined
  ? T
  : never

export type UpdatePayload = {
  kind: 'update'
  text: string
  blocks: unknown[]
  effectiveTeamId?: string
  conversationTeamId?: string
  closed: boolean
  revision?: number
  attachClosedOrphan?: boolean
}

export type AttachOrphanOpenPayload = {
  kind: 'attach_orphan_open'
  open: OpenInputRequest
  effectiveTeamId?: string
  conversationTeamId?: string
}

export type ResolvedRetryPayload = { kind: 'drop' } | UpdatePayload | AttachOrphanOpenPayload

export function resolveOrphanClosedCopy(
  request: DecisionCardRequest,
  closed: OrphanClosedRecord | undefined,
  sensitive: boolean,
) {
  if (closed) {
    return buildResolvedCopy({
      resolution: closed.resolution,
      outcome: closed.outcome,
      question: closed.question,
      sensitive: sensitive || closed.resolution?.sensitive,
    })
  }

  return {
    question: sensitive ? undefined : request.question,
    sensitive,
    statusText: 'This question is no longer open.',
    chosenOption: undefined,
    fallbackText: 'This question is no longer open.',
  }
}

function buildClosedJobPayload(args: {
  resolution?: DecisionClosureMeta
  outcome?: ClosedOutcome
  question?: string
  sensitive?: boolean
  effectiveTeamId?: string
  conversationTeamId?: string
  attachClosedOrphan?: boolean
}): UpdatePayload {
  const copy = buildResolvedCopy(args)

  return {
    kind: 'update',
    text: copy.fallbackText,
    blocks: buildResolvedDecisionBlocks(copy),
    effectiveTeamId: args.effectiveTeamId,
    conversationTeamId: args.conversationTeamId,
    closed: true,
    attachClosedOrphan: args.attachClosedOrphan,
  }
}

function resolveClosedPayloadFromRecord(
  job: SlackDecisionReconcileJob,
  closed: {
    question: string
    outcome: ClosedOutcome
    resolution?: DecisionClosureMeta
    slackMessages?: { workspaceId: string; channel: string; ts: string }[]
  },
  effectiveTeamId: string | undefined,
  conversationTeamId: string | undefined,
): UpdatePayload {
  const sensitive =
    job.sensitive ?? closed.resolution?.sensitive ?? job.fallbackResolution?.sensitive
  const isOrphan = job.kind === 'orphan_open' || job.kind === 'orphan_closed'
  const attachClosedOrphan = isOrphan && !matchesRecordedSlackMessage(closed.slackMessages, job.ref)

  return buildClosedJobPayload({
    resolution: closed.resolution ?? job.fallbackResolution,
    outcome: closed.outcome,
    question: closed.question || job.question,
    sensitive,
    effectiveTeamId,
    conversationTeamId,
    attachClosedOrphan,
  })
}

export function buildOpenJobPayload(
  sessionId: string,
  open: OpenInputRequest,
  effectiveTeamId: string | undefined,
  conversationTeamId: string | undefined,
): UpdatePayload {
  return {
    kind: 'update',
    text: buildDecisionFallbackText(open),
    blocks: buildDecisionCardBlocks({ sessionId, teamId: effectiveTeamId, request: open }),
    effectiveTeamId,
    conversationTeamId,
    closed: false,
    revision: open.revision ?? 0,
  }
}

export async function loadConversationForJob(sessionId: string) {
  try {
    return await getConversationBySessionId(sessionId)
  } catch (error) {
    throw new AppError(
      503,
      'slack_reconcile_db_error',
      'Transient error reading conversation for Slack reconciliation retry',
      undefined,
      { cause: error },
    )
  }
}

function resolveOpenOrFallbackPayload(
  job: SlackDecisionReconcileJob,
  fresh: NonNullable<Awaited<ReturnType<typeof getConversationBySessionId>>>,
  effectiveTeamId: string | undefined,
  conversationTeamId: string | undefined,
): ResolvedRetryPayload {
  const open = fresh.archivedAt
    ? undefined
    : fresh.inputRequests?.find((entry) => entry.id === job.requestId)

  if (open) {
    if (matchesRecordedSlackMessage(open.slackMessages, job.ref)) {
      return buildOpenJobPayload(job.sessionId, open, effectiveTeamId, conversationTeamId)
    }
    if (isOrphanRetryJob(job)) {
      return { kind: 'attach_orphan_open', open, effectiveTeamId, conversationTeamId }
    }

    return { kind: 'drop' }
  }
  if (isOrphanRetryJob(job)) {
    return { kind: 'drop' }
  }
  if (job.fallbackResolution) {
    return buildClosedJobPayload({
      resolution: job.fallbackResolution,
      question: job.question,
      sensitive: job.sensitive ?? job.fallbackResolution.sensitive,
      effectiveTeamId,
      conversationTeamId,
    })
  }

  return { kind: 'drop' }
}

export async function resolveAuthoritativePayload(
  job: SlackDecisionReconcileJob,
): Promise<ResolvedRetryPayload> {
  // Drop legacy or incomplete jobs without verifiable session ownership; never post unverified payloads.
  if (!job.sessionId || !job.ownerUserId) return { kind: 'drop' }
  const fresh = await loadConversationForJob(job.sessionId)

  // Session was confirmed deleted in MongoDB (or belongs to another owner): never post to Slack.
  if (fresh?.userId !== job.ownerUserId) return { kind: 'drop' }
  const effectiveTeamId = job.ref.teamId ?? job.teamId ?? fresh.teamId
  const conversationTeamId = fresh.teamId ?? job.teamId
  const closed = fresh.closedInputRequests?.find((entry) => entry.id === job.requestId)

  if (closed) {
    return resolveClosedPayloadFromRecord(job, closed, effectiveTeamId, conversationTeamId)
  }

  return resolveOpenOrFallbackPayload(job, fresh, effectiveTeamId, conversationTeamId)
}

export function isOrphanRetryJob(job: SlackDecisionReconcileJob): boolean {
  return job.kind === 'orphan_open' || job.kind === 'orphan_closed'
}

export async function hasMatchingOrphanThreadBinding(
  job: SlackDecisionReconcileJob,
  effectiveTeamId: string | undefined,
): Promise<boolean> {
  if (!job.ref.threadTs) return false
  let thread: Awaited<ReturnType<typeof getSlackAgentThreadBySessionId>>

  try {
    thread = await getSlackAgentThreadBySessionId(job.sessionId)
  } catch (error) {
    throw new AppError(
      503,
      'slack_reconcile_db_error',
      'Transient error reading Slack thread binding for orphan reconciliation retry',
      undefined,
      { cause: error },
    )
  }
  if (!thread) return false
  if (thread.slackWorkspaceId !== job.ref.workspaceId) return false
  if (thread.slackChannelId !== job.ref.channel) return false
  if (thread.slackThreadTs !== job.ref.threadTs) return false
  if (effectiveTeamId && thread.teamId && thread.teamId !== effectiveTeamId) return false

  return true
}

export async function persistOrphanOpenRef(
  job: Pick<SlackDecisionReconcileJob, 'sessionId' | 'ownerUserId' | 'requestId' | 'ref'>,
  expectedRevision: number,
): Promise<boolean> {
  try {
    return await recordInputRequestSlackMessage(
      job.sessionId,
      job.ownerUserId,
      job.requestId,
      job.ref,
      expectedRevision,
    )
  } catch (error) {
    throw new AppError(
      503,
      'slack_reconcile_db_error',
      'Transient error persisting Slack decision card reference',
      undefined,
      { cause: error },
    )
  }
}

export async function persistOrphanClosedRef(
  job: Pick<SlackDecisionReconcileJob, 'sessionId' | 'ownerUserId' | 'requestId' | 'ref'>,
): Promise<boolean> {
  try {
    return await recordClosedInputRequestSlackMessage(
      job.sessionId,
      job.ownerUserId,
      job.requestId,
      job.ref,
    )
  } catch (error) {
    throw new AppError(
      503,
      'slack_reconcile_db_error',
      'Transient error persisting closed Slack decision card reference',
      undefined,
      { cause: error },
    )
  }
}
