import { logError } from '@/lib/observability'
import { fetchSlackThreadReplies } from '@/lib/slack/api'

import { buildPublishCorrelationBlockId } from './slack-decision-blocks'
import {
  extractRetryAfterMs,
  getSlackErrorCode,
  hasHttp429Status,
  isDefinitiveSlackApiRefusal,
} from './slack-decision-errors'
import { matchesRecordedSlackMessage } from './slack-decision-format'
import { reconcileOrphanedPost } from './slack-decision-refresh'
import { loadConversationForJob, persistOrphanOpenRef } from './slack-decision-retry-payload'
import { clearPublishLookupCursor } from './slack-decision-retry-schedule'
import { noteCardProgress, slackCardKey } from './slack-decision-sync'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { RetryCollection, SlackDecisionReconcileJob } from './slack-decision-retry-store'
import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

const REPLIES_OLDEST_SKEW_SEC = 5
const LOOKUP_PAGE_SIZE = 200
const MAX_LOOKUP_PAGES_PER_SWEEP = 8

export type PublishLookupResult =
  | { kind: 'found'; ts: string }
  | { kind: 'exhausted' }
  | { kind: 'stale' }
  | { kind: 'cursor_reset'; retryAfterMs?: number }
  | {
      kind: 'incomplete'
      cursorAdvanced: boolean
      nextCursor?: string
      retryAfterMs?: number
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

const trimCursor = (raw: string | undefined): string | undefined => {
  const trimmed = raw?.trim()

  return trimmed && trimmed.length > 0 ? trimmed : undefined
}

const buildLookupOldest = (job: SlackDecisionReconcileJob): string | undefined =>
  job.publishStartedAt
    ? String(
        Math.max(0, Math.floor(job.publishStartedAt.getTime() / 1000) - REPLIES_OLDEST_SKEW_SEC),
      )
    : undefined

function handleLookupPageError(args: {
  job: SlackDecisionReconcileJob
  error: unknown
  cursor: string | undefined
  initialCursor: string | undefined
}): PublishLookupResult {
  const { job, error, cursor, initialCursor } = args
  const retryAfterMs = extractRetryAfterMs(error)
  const isRateLimited429 = hasHttp429Status(error)

  if (!isRateLimited429 && getSlackErrorCode(error) === 'invalid_cursor') {
    logError('slack.decision.publish_lookup_cursor_reset', error, {
      request_id: job.requestId,
      session_id: job.sessionId,
      retryable: true,
    })

    return { kind: 'cursor_reset', retryAfterMs }
  }
  if (!isRateLimited429 && isDefinitiveSlackApiRefusal(error)) throw error
  const nextCursor = cursor && cursor !== initialCursor ? cursor : undefined
  const cursorAdvanced = nextCursor !== undefined

  logError('slack.decision.publish_lookup_retry', error, {
    request_id: job.requestId,
    session_id: job.sessionId,
    retryable: true,
    cursor_advanced: cursorAdvanced,
    ...(retryAfterMs !== undefined ? { retry_after_ms: retryAfterMs } : {}),
  })

  return { kind: 'incomplete', cursorAdvanced, nextCursor, retryAfterMs }
}

const incompleteLookupResult = (
  cursor: string | undefined,
  initialCursor: string | undefined,
): PublishLookupResult => {
  const advancedCursor = cursor && cursor !== initialCursor ? cursor : undefined

  return {
    kind: 'incomplete',
    cursorAdvanced: advancedCursor !== undefined,
    nextCursor: advancedCursor,
  }
}

async function finishExhaustedLookup(
  col: RetryCollection,
  job: SlackDecisionReconcileJob,
  initialCursor: string | undefined,
): Promise<PublishLookupResult> {
  if (!initialCursor) return { kind: 'exhausted' }
  const cleared = await clearPublishLookupCursor(col, job)

  if (cleared === 'cas_miss') return { kind: 'stale' }
  if (cleared === 'db_error') return { kind: 'incomplete', cursorAdvanced: false }

  return { kind: 'exhausted' }
}

/**
 * Walks `conversations.replies` following `nextCursor` across pages using the live
 * `publish_intent` job read under lock. Returns cursor progress / reset instructions for
 * atomic CAS persistence inside the lock, and returns `stale` if clearing a finished cursor
 * loses its CAS against a deleted or replaced job.
 */
export async function lookupPublishCorrelationInThread(args: {
  col: RetryCollection
  job: SlackDecisionReconcileJob
  botToken: string
  threadTs: string
  correlationId: string
}): Promise<PublishLookupResult> {
  const { col, job, botToken, threadTs, correlationId } = args
  const oldest = buildLookupOldest(job)
  const initialCursor = trimCursor(job.publishLookupCursor)
  let cursor = initialCursor

  for (let page = 0; page < MAX_LOOKUP_PAGES_PER_SWEEP; page += 1) {
    let pageResult: Awaited<ReturnType<typeof fetchSlackThreadReplies>>

    try {
      pageResult = await fetchSlackThreadReplies({
        token: botToken,
        channel: job.ref.channel,
        threadTs,
        maxMessages: LOOKUP_PAGE_SIZE,
        maxPages: 1,
        oldest,
        cursor,
      })
    } catch (error) {
      return handleLookupPageError({ job, error, cursor, initialCursor })
    }
    const matchedTs = findPostedMessageByCorrelationId(pageResult.messages, correlationId)

    if (matchedTs) return { kind: 'found', ts: matchedTs }
    const nextCursor = trimCursor(pageResult.nextCursor)

    if (nextCursor) {
      cursor = nextCursor
      continue
    }
    if (!pageResult.hasMore) return await finishExhaustedLookup(col, job, initialCursor)

    return incompleteLookupResult(cursor, initialCursor)
  }

  return incompleteLookupResult(cursor, initialCursor)
}

const buildFallbackRequest = (job: SlackDecisionReconcileJob): DecisionCardRequest => ({
  id: job.requestId,
  category: job.sensitive ? 'credential' : 'approval',
  question: job.question ?? '',
  askedAt: job.publishStartedAt ?? new Date(),
  status: 'open',
  revision: job.publishRevision ?? 0,
})

export const orphanRefInput = (job: SlackDecisionReconcileJob, ref: SlackDecisionMessageRef) => ({
  sessionId: job.sessionId,
  ownerUserId: job.ownerUserId,
  requestId: job.requestId,
  ref,
})

export const handOffOrphan = (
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
    strictHandoff: true,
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

export async function reconcileMatchedPost(args: {
  job: SlackDecisionReconcileJob
  lease: SlackCardLeaseGuard
  realRef: SlackDecisionMessageRef
  effectiveTeamId: string | undefined
  open: (DecisionCardRequest & { slackMessages?: SlackDecisionMessageRef[] }) | undefined
}): Promise<{ action: 'drop' } | { action: 'retry' }> {
  const { job, lease, realRef, effectiveTeamId, open } = args

  if (open && (open.revision ?? 0) === (job.publishRevision ?? 0)) {
    const fast = await tryFastAttachOpenRef(job, lease, realRef, open)

    if (fast === 'done') return { action: 'drop' }
    if (fast === 'retry') return { action: 'retry' }
  }
  await handOffOrphan(job, effectiveTeamId, open ?? buildFallbackRequest(job), realRef)

  return { action: 'drop' }
}
