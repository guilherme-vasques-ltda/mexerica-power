// A Gmail message the owner reviews before it goes (MEP-805). The agent proposes;
// only the owner's own click, on this server, sends. At most one attempt per
// proposal: a single conditional write decides it, the account and tool are checked
// again after that write and before the send, and nothing ever sends twice.
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { GMAIL_SEND_KIND, checkMail, digestOf, revisionOf } from './approval-edit'
import { ReviewChanged } from './gmail-review-composio'
import { decideReview, readSnapshot } from './gmail-review-decide'
import { snapshotHashOf, unusableReason } from './gmail-review-snapshot'

import type { MailContent } from './approval-edit'
import type { SendOutcome } from './gmail-review-composio'
import type { LocalState, RemoteState } from './gmail-review-snapshot'
import type {
  GmailReviewStore,
  OriginBinding,
  ReviewScope,
  ReviewStatus,
} from './gmail-review-store'

export type { DecisionResult } from './gmail-review-decide'

export const REVIEW_TTL_MS = 10 * 60_000
/** A proposal shorter-lived than this is refused: no one could review it in time. */
const MIN_REVIEW_MS = 60_000

/** Receipts stay at least this long, and past the proposing token's own expiry. */
const RECEIPT_MS = 24 * 3_600_000

/** The sweep reports an attempt still running after this as unknown. */
export const STUCK_AFTER_MS = 60_000

export type ReviewDeps = {
  store: Pick<GmailReviewStore, 'create' | 'get' | 'claim' | 'finish' | 'expirePending'>
  local: (origin: OriginBinding, selection: string | null) => Promise<LocalState>
  remote: (local: LocalState) => Promise<RemoteState>
  send: (body: string, timeoutMs: number) => Promise<SendOutcome>
  now: () => number
  newId: () => string
}

const changedState = (reason: string) =>
  new AppError(
    409,
    'gmail_review_unavailable',
    'This Gmail account cannot be reviewed here now. Nothing was sent.',
    { reason },
  )

export function createGmailReviewService(deps: ReviewDeps) {
  async function propose(input: {
    origin: OriginBinding
    selection: string | null
    requestId: string
    mail: MailContent
  }): Promise<{ approvalId: string; status: ReviewStatus; expiresAt: Date }> {
    const { origin, selection } = input

    if (!origin.jti) throw new AppError(403, 'forbidden', 'This token cannot propose a review')
    const checked = checkMail(input.mail)

    if (!checked.ok) {
      throw new AppError(422, 'invalid_field', 'A field of the message is not accepted', {
        field: checked.field,
        problem: checked.problem,
      })
    }
    const now = deps.now()
    const expiresAt = new Date(Math.min(now + REVIEW_TTL_MS, origin.exp * 1000))

    if (expiresAt.getTime() - now < MIN_REVIEW_MS) {
      throw new AppError(409, 'origin_expiring', 'This conversation token expires too soon')
    }
    let read: Awaited<ReturnType<typeof readSnapshot>>

    try {
      read = await readSnapshot(deps, origin, selection)
    } catch (error) {
      if (error instanceof ReviewChanged) throw changedState(error.reason)
      throw new AppError(503, 'gmail_review_check_unavailable', 'The account could not be checked')
    }
    const unusable = unusableReason(read.snapshot)

    if (unusable) throw changedState(unusable)
    const mail = checked.value
    const approvalId = deps.newId()
    const snapshotHash = snapshotHashOf(read.snapshot)
    const proposalDigest = digestOf([GMAIL_SEND_KIND, 'proposal', mail])
    const created = await deps.store.create({
      _id: approvalId,
      kind: GMAIL_SEND_KIND,
      teamId: origin.tid,
      ownerId: origin.own,
      sessionId: origin.sid,
      requestId: input.requestId,
      requestHash: digestOf([GMAIL_SEND_KIND, 'request', selection, mail]),
      status: 'pending',
      revision: revisionOf({ approvalId, snapshotHash, expiresAt, proposalDigest }),
      proposalDigest,
      snapshot: read.snapshot,
      snapshotHash,
      origin,
      selection,
      from: read.local.login,
      content: mail,
      createdAt: new Date(now),
      expiresAt,
      purgeAt: new Date(Math.max(now + RECEIPT_MS, origin.exp * 1000 + 3_600_000)),
    })

    if (!created.replayed) {
      logEvent('info', 'mexerica.gmail_review.proposed', { approval_id: approvalId })
    }

    return {
      approvalId: created.review._id,
      status: created.review.status,
      expiresAt: created.review.expiresAt,
    }
  }

  return {
    propose,
    decide: (scope: ReviewScope, approvalId: string, raw: Uint8Array) =>
      decideReview(deps, scope, approvalId, raw),
  }
}

export type GmailReviewService = ReturnType<typeof createGmailReviewService>
