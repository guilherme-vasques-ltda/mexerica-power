import { logError } from '@/lib/observability'
import { fetchSlackThreadReplies } from '@/lib/slack/api'

import { buildPublishCorrelationBlockId } from './slack-decision-blocks'
import {
  extractRetryAfterMs,
  getSlackErrorCode,
  isDefinitiveSlackApiRefusal,
} from './slack-decision-errors'
import { jobCasFilter, resolveRetryCollection } from './slack-decision-retry-store'

import type { SlackDecisionReconcileJob } from './slack-decision-retry-store'

const REPLIES_OLDEST_SKEW_SEC = 5
const LOOKUP_PAGE_SIZE = 200
const MAX_LOOKUP_PAGES_PER_SWEEP = 8

export type PublishLookupResult =
  | { kind: 'found'; ts: string }
  | { kind: 'exhausted' }
  | { kind: 'stale' }
  | { kind: 'incomplete'; cursorAdvanced: boolean; retryAfterMs?: number }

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

const cursorCasFilter = (
  job: SlackDecisionReconcileJob,
  expectedPrevCursor: string | undefined,
) => ({
  ...jobCasFilter(job),
  publishLookupCursor: expectedPrevCursor ?? { $exists: false },
})

async function loadLivePublishIntentJob(
  job: SlackDecisionReconcileJob,
): Promise<SlackDecisionReconcileJob | null> {
  const resolved = resolveRetryCollection()

  if (!resolved) return job
  const filter = jobCasFilter(job)

  if (resolved.col.findOne) return await resolved.col.findOne(filter)
  const [live] = await resolved.col.find(filter, { limit: 1 }).toArray()

  return live ?? null
}

async function savePublishLookupCursor(
  job: SlackDecisionReconcileJob,
  cursor: string | null,
  expectedPrevCursor: string | undefined,
): Promise<boolean> {
  const resolved = resolveRetryCollection()

  if (!resolved) return false
  const update =
    cursor === null
      ? { $unset: { publishLookupCursor: '' }, $set: { updatedAt: new Date() } }
      : { $set: { publishLookupCursor: cursor, updatedAt: new Date() } }

  try {
    const res = (await resolved.col.updateOne(cursorCasFilter(job, expectedPrevCursor), update)) as
      { matchedCount?: number } | undefined

    return res?.matchedCount !== 0
  } catch (error) {
    logError('slack.decision.publish_lookup_cursor_save_error', error, {
      request_id: job.requestId,
      session_id: job.sessionId,
    })

    return false
  }
}

async function persistCursorIfAdvanced(
  job: SlackDecisionReconcileJob,
  cursor: string | undefined,
  initialCursor: string | undefined,
): Promise<boolean> {
  if (!cursor || cursor === initialCursor) return false

  return await savePublishLookupCursor(job, cursor, initialCursor)
}

async function handleLookupPageError(args: {
  job: SlackDecisionReconcileJob
  error: unknown
  cursor: string | undefined
  initialCursor: string | undefined
}): Promise<PublishLookupResult> {
  const { job, error, cursor, initialCursor } = args
  const slackCode = getSlackErrorCode(error)

  if (slackCode === 'invalid_cursor') {
    if (initialCursor) await savePublishLookupCursor(job, null, initialCursor)
    logError('slack.decision.publish_lookup_cursor_reset', error, {
      request_id: job.requestId,
      session_id: job.sessionId,
      retryable: true,
    })

    return { kind: 'incomplete', cursorAdvanced: false }
  }
  const cursorAdvanced = await persistCursorIfAdvanced(job, cursor, initialCursor)

  if (isDefinitiveSlackApiRefusal(error)) throw error
  const retryAfterMs = extractRetryAfterMs(error)

  logError('slack.decision.publish_lookup_retry', error, {
    request_id: job.requestId,
    session_id: job.sessionId,
    retryable: true,
    cursor_advanced: cursorAdvanced,
    ...(retryAfterMs !== undefined ? { retry_after_ms: retryAfterMs } : {}),
  })

  return { kind: 'incomplete', cursorAdvanced, retryAfterMs }
}

/**
 * Re-reads the live `publish_intent` job under lock, walks `conversations.replies`
 * following `nextCursor`, and persists `publishLookupCursor` with CAS on the previous
 * cursor so concurrent sweeps never regress pagination and transient/inconclusive errors
 * preserve `publish_intent`.
 */
export async function lookupPublishCorrelationInThread(args: {
  job: SlackDecisionReconcileJob
  botToken: string
  threadTs: string
  correlationId: string
}): Promise<PublishLookupResult> {
  const { job, botToken, threadTs, correlationId } = args
  const liveJob = await loadLivePublishIntentJob(job)

  if (!liveJob) return { kind: 'stale' }
  const oldest = buildLookupOldest(liveJob)
  const initialCursor = trimCursor(liveJob.publishLookupCursor)
  let cursor = initialCursor

  for (let page = 0; page < MAX_LOOKUP_PAGES_PER_SWEEP; page += 1) {
    let pageResult: Awaited<ReturnType<typeof fetchSlackThreadReplies>>

    try {
      pageResult = await fetchSlackThreadReplies({
        token: botToken,
        channel: liveJob.ref.channel,
        threadTs,
        maxMessages: LOOKUP_PAGE_SIZE,
        maxPages: 1,
        oldest,
        cursor,
      })
    } catch (error) {
      return await handleLookupPageError({ job: liveJob, error, cursor, initialCursor })
    }
    const matchedTs = findPostedMessageByCorrelationId(pageResult.messages, correlationId)

    if (matchedTs) return { kind: 'found', ts: matchedTs }
    const nextCursor = trimCursor(pageResult.nextCursor)

    if (nextCursor) {
      cursor = nextCursor
      continue
    }
    if (!pageResult.hasMore) {
      if (initialCursor) await savePublishLookupCursor(liveJob, null, initialCursor)

      return { kind: 'exhausted' }
    }
    const cursorAdvanced = await persistCursorIfAdvanced(liveJob, cursor, initialCursor)

    return { kind: 'incomplete', cursorAdvanced }
  }
  const cursorAdvanced = await persistCursorIfAdvanced(liveJob, cursor, initialCursor)

  return { kind: 'incomplete', cursorAdvanced }
}
