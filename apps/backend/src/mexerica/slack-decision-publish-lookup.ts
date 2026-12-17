import { logError } from '@/lib/observability'
import { fetchSlackThreadReplies } from '@/lib/slack/api'

import { buildPublishCorrelationBlockId } from './slack-decision-blocks'
import { jobCasFilter, resolveRetryCollection } from './slack-decision-retry-store'

import type { SlackDecisionReconcileJob } from './slack-decision-retry-store'

const REPLIES_OLDEST_SKEW_SEC = 5
const LOOKUP_PAGE_SIZE = 200
const MAX_LOOKUP_PAGES_PER_SWEEP = 8

export type PublishLookupResult =
  { kind: 'found'; ts: string } | { kind: 'exhausted' } | { kind: 'incomplete' }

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

async function savePublishLookupCursor(
  job: SlackDecisionReconcileJob,
  cursor: string | null,
): Promise<void> {
  const resolved = resolveRetryCollection()

  if (!resolved) return
  const update =
    cursor === null
      ? { $unset: { publishLookupCursor: '' }, $set: { updatedAt: new Date() } }
      : { $set: { publishLookupCursor: cursor, updatedAt: new Date() } }

  try {
    await resolved.col.updateOne(jobCasFilter(job), update)
  } catch (error) {
    logError('slack.decision.publish_lookup_cursor_save_error', error, {
      request_id: job.requestId,
      session_id: job.sessionId,
    })
  }
}

async function persistCursorIfAdvanced(
  job: SlackDecisionReconcileJob,
  cursor: string | undefined,
  initialCursor: string | undefined,
): Promise<void> {
  if (cursor && cursor !== initialCursor) await savePublishLookupCursor(job, cursor)
}

/**
 * Walks `conversations.replies` following `nextCursor` across pages and persists
 * `publishLookupCursor` on transient errors or per-sweep page caps so multi-page threads
 * resume instead of restarting from page 1 or dropping `publish_intent`.
 */
export async function lookupPublishCorrelationInThread(args: {
  job: SlackDecisionReconcileJob
  botToken: string
  threadTs: string
  correlationId: string
}): Promise<PublishLookupResult> {
  const { job, botToken, threadTs, correlationId } = args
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
      await persistCursorIfAdvanced(job, cursor, initialCursor)
      throw error
    }
    const matchedTs = findPostedMessageByCorrelationId(pageResult.messages, correlationId)

    if (matchedTs) return { kind: 'found', ts: matchedTs }
    const nextCursor = trimCursor(pageResult.nextCursor)

    if (nextCursor) {
      cursor = nextCursor
      continue
    }
    if (!pageResult.hasMore) {
      if (initialCursor) await savePublishLookupCursor(job, null)

      return { kind: 'exhausted' }
    }
    await persistCursorIfAdvanced(job, cursor, initialCursor)

    return { kind: 'incomplete' }
  }
  await persistCursorIfAdvanced(job, cursor, initialCursor)

  return { kind: 'incomplete' }
}
