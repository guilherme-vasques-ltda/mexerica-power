import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { buildDecisionCardBlocks, buildDecisionFallbackText } from './slack-decision-blocks'
import {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  matchesRecordedSlackMessage,
} from './slack-decision-format'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'

type ClosedOutcome = 'answered' | 'withdrawn' | 'answered_in_chat'
type OrphanClosedRecord = {
  question?: string
  outcome?: ClosedOutcome
  resolution?: DecisionClosureMeta
}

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

export type UpdatePayload = {
  kind: 'update'
  text: string
  blocks: unknown[]
  effectiveTeamId?: string
  conversationTeamId?: string
  closed: boolean
  revision?: number
}

export type ResolvedRetryPayload = { kind: 'drop' } | UpdatePayload

function buildClosedJobPayload(args: {
  resolution?: DecisionClosureMeta
  outcome?: 'answered' | 'withdrawn' | 'answered_in_chat'
  question?: string
  sensitive?: boolean
  effectiveTeamId?: string
  conversationTeamId?: string
}): UpdatePayload {
  const copy = buildResolvedCopy(args)

  return {
    kind: 'update',
    text: copy.fallbackText,
    blocks: buildResolvedDecisionBlocks(copy),
    effectiveTeamId: args.effectiveTeamId,
    conversationTeamId: args.conversationTeamId,
    closed: true,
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
): UpdatePayload {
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

async function loadConversationForJob(sessionId: string) {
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

function resolveJobTeamContext(
  job: SlackDecisionReconcileJob,
  fresh: Awaited<ReturnType<typeof getConversationBySessionId>>,
) {
  return {
    effectiveTeamId: job.ref.teamId ?? job.teamId ?? fresh?.teamId,
    conversationTeamId: fresh?.teamId ?? job.teamId,
  }
}

export async function resolveAuthoritativePayload(
  job: SlackDecisionReconcileJob,
): Promise<ResolvedRetryPayload> {
  if (!job.sessionId) {
    if (!job.fallbackResolution) return { kind: 'drop' }
    const { effectiveTeamId, conversationTeamId } = resolveJobTeamContext(job, null)

    return buildClosedJobPayload({
      resolution: job.fallbackResolution,
      question: job.question,
      sensitive: job.sensitive ?? job.fallbackResolution.sensitive,
      effectiveTeamId,
      conversationTeamId,
    })
  }
  const fresh = await loadConversationForJob(job.sessionId)

  // Session was confirmed deleted in MongoDB: never send stored job data to Slack.
  if (!fresh) return { kind: 'drop' }
  const { effectiveTeamId, conversationTeamId } = resolveJobTeamContext(job, fresh)
  const closed = fresh.closedInputRequests?.find((entry) => entry.id === job.requestId)

  if (closed) {
    return resolveClosedPayloadFromRecord(job, closed, effectiveTeamId, conversationTeamId)
  }
  const open = fresh.archivedAt
    ? undefined
    : fresh.inputRequests?.find((entry) => entry.id === job.requestId)

  if (open && matchesRecordedSlackMessage(open.slackMessages, job.ref)) {
    return buildOpenJobPayload(job.sessionId, open, effectiveTeamId, conversationTeamId)
  }
  if (!job.fallbackResolution) return { kind: 'drop' }

  return buildClosedJobPayload({
    resolution: job.fallbackResolution,
    question: job.question,
    sensitive: job.sensitive ?? job.fallbackResolution.sensitive,
    effectiveTeamId,
    conversationTeamId,
  })
}
