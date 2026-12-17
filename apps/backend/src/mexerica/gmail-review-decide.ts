// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Deciding a reviewed Gmail message (MEP-805): reject, approve or edit and approve.
// One conditional write picks the winner; only the winner checks the account and the
// tool again and sends, once. A decision that loses, or cannot be confirmed, sends nothing.
import { logEvent } from '@/lib/observability'

import {
  applyDecision,
  checkBody,
  digestOf,
  executionBody,
  finalDigestOf,
  readDecision,
} from './approval-edit'
import { appendProvenanceBlock } from './connector-provenance-format'
import { ReviewChanged } from './gmail-review-composio'
import { OutOfTime, before } from './gmail-review-deadline'
import { buildSnapshot, sendTargetOf, snapshotHashOf } from './gmail-review-snapshot'

import type { ReviewDecision } from './approval-edit'
import type { ReviewDeps } from './gmail-review-service'
import type { GmailReview, OriginBinding, ReviewScope, ReviewStatus } from './gmail-review-store'

/** Everything between winning a decision and starting the send must fit in this. */
export const EXECUTION_BUDGET_MS = 20_000
const SEND_TIMEOUT_MS = 15_000

export type DecisionResult = { status: 200 | 400 | 404 | 409 | 413 | 422 | 503; body: object }

const log = (event: string, id: string, fields: object = {}) => {
  logEvent('info', `mexerica.gmail_review.${event}`, { approval_id: id, ...fields })
}

const conflict = (code: string, extra: object = {}): DecisionResult => ({
  status: 409,
  body: { code, ...extra },
})
const notSent: DecisionResult = { status: 503, body: { code: 'failed_before_send' } }
const unconfirmed: DecisionResult = { status: 503, body: { code: 'decision_unconfirmed' } }

/** Local and remote state as one snapshot; a refusal from either is a change. */
export async function readSnapshot(
  deps: ReviewDeps,
  origin: OriginBinding,
  selection: string | null,
) {
  const local = await deps.local(origin, selection)

  return { local, snapshot: buildSnapshot(origin, local, await deps.remote(local)) }
}

/** The 409 a decision that found nothing to take gets, from the review as it is now. */
function lostDecision(review: GmailReview | null, revision: string, nowMs: number): DecisionResult {
  if (!review) return { status: 404, body: { code: 'not_found' } }
  const lapsed = review.status === 'pending' && review.expiresAt.getTime() <= nowMs

  if (review.status === 'expired' || lapsed) return conflict('expired')
  if (review.status === 'pending' && review.revision !== revision) {
    return conflict('revision_mismatch')
  }

  return conflict('already_decided', { status: review.status })
}

/** Records the winner's outcome; a lost write leaves it for the sweep, reported as unknown. */
async function finish(
  deps: ReviewDeps,
  review: GmailReview,
  attemptId: string,
  status: Exclude<ReviewStatus, 'pending' | 'executing'>,
  reason?: string,
): Promise<boolean> {
  const done = await deps.store
    .finish({ id: review._id, attemptId, status, ...(reason ? { reason } : {}) })
    .catch(() => false)

  log('finished', review._id, { status, recorded: done })

  return done
}

/** Checks everything again, then sends once. Returns the outcome; never throws. */
async function execute(
  deps: ReviewDeps,
  review: GmailReview,
  attemptId: string,
  body: string,
  startedAt: number,
): Promise<DecisionResult> {
  const deadline = startedAt + EXECUTION_BUDGET_MS
  const within = <T>(work: Promise<T>) => before(deps, deadline, work)
  const stale = async () => {
    await finish(deps, review, attemptId, 'stale')

    return conflict('stale')
  }

  try {
    const current = await within(readSnapshot(deps, review.origin, review.selection))

    if (snapshotHashOf(current.snapshot) !== review.snapshotHash) return await stale()
    // After the remote reads: the owner's access, revocation and choice once more,
    // that this attempt still holds the review, and that its time is not up.
    const last = await within(deps.local(review.origin, review.selection))
    const lastSnapshot = buildSnapshot(review.origin, last, {
      accountStatus: review.snapshot.composio.status,
      accountUserId: review.snapshot.composio.accountUserId,
      accountToolkit: review.snapshot.composio.toolkit,
      verifiedLogin: review.snapshot.identity,
      tool: review.snapshot.tool,
    })

    if (snapshotHashOf(lastSnapshot) !== review.snapshotHash) return await stale()
    const held = await within(deps.store.get(review, review._id))

    if (held?.status !== 'executing' || held.attemptId !== attemptId) {
      return conflict('already_decided', { status: held?.status ?? 'unknown' })
    }
  } catch (error) {
    if (error instanceof ReviewChanged && error.reason === 'origin_expired') {
      await finish(deps, review, attemptId, 'expired')

      return conflict('expired')
    }
    if (error instanceof ReviewChanged) return await stale()
    const reason = error instanceof OutOfTime ? 'execution_budget' : 'check_unavailable'

    await finish(deps, review, attemptId, 'failed_before_send', reason)

    return notSent
  }
  // Right before the send: the review's and the proposing token's own deadlines.
  const now = deps.now()

  if (now >= review.expiresAt.getTime() || now >= review.origin.exp * 1000) {
    await finish(deps, review, attemptId, 'expired')

    return conflict('expired')
  }
  const remaining = deadline - now

  if (remaining <= 0) {
    await finish(deps, review, attemptId, 'failed_before_send', 'execution_budget')

    return notSent
  }
  const outcome = await deps.send(body, Math.min(remaining, SEND_TIMEOUT_MS))

  if (outcome === 'refused') {
    await finish(deps, review, attemptId, 'failed_before_send', 'provider_refused')

    return notSent
  }
  const recorded = await finish(deps, review, attemptId, outcome)

  return {
    status: 200,
    body: { approvalId: review._id, status: recorded ? outcome : 'unknown' },
  }
}

/**
 * A claim that answered after the deadline is never sent; if it did win, its review is
 * closed unsent, as expired when its time ran out meanwhile.
 */
async function closeLateClaim(
  deps: ReviewDeps,
  claim: Promise<GmailReview | null>,
  attemptId: string,
) {
  const won = await claim.catch(() => null)

  if (!won) return
  if (deps.now() >= Math.min(won.expiresAt.getTime(), won.origin.exp * 1000)) {
    await finish(deps, won, attemptId, 'expired')
  } else {
    await finish(deps, won, attemptId, 'failed_before_send', 'execution_budget')
  }
}

export type DecideOptions = {
  /** Client declared support for rendering an immutable provenance footer (MEP-900). */
  supportsProvenanceFooter?: boolean
}

async function approve(
  deps: ReviewDeps,
  scope: ReviewScope,
  review: GmailReview,
  decision: Exclude<ReviewDecision, { decision: 'reject' }>,
  options?: DecideOptions,
): Promise<DecisionResult> {
  if (!review.content) return conflict('already_decided', { status: review.status })
  if (review.provenanceStamp && !options?.supportsProvenanceFooter) {
    return conflict('client_upgrade_required')
  }
  const applied = applyDecision(review.content, decision)

  if (!applied.ok) {
    const { code, field, problem } = applied

    return { status: 422, body: { code, field, problem } }
  }
  let mail = applied.mail

  if (review.provenanceStamp) {
    const stamped = checkBody(appendProvenanceBlock(mail.body, review.provenanceStamp))

    if (!stamped.ok) {
      return {
        status: 422,
        body: { code: 'invalid_field', field: stamped.field, problem: stamped.problem },
      }
    }
    mail = { ...mail, body: stamped.value }
  }
  const body = executionBody(sendTargetOf(review.snapshot), mail)
  const finalDigest = finalDigestOf({
    revision: review.revision,
    snapshotHash: review.snapshotHash,
    executionBody: body,
  })
  const startedAt = deps.now()
  const attemptId = deps.newId()
  const claim = deps.store.claim({
    scope,
    id: review._id,
    revision: decision.revision,
    proposalDigest: review.proposalDigest,
    to: 'executing',
    attemptId,
    finalDigest,
  })
  let prior: GmailReview | null

  try {
    prior = await before(deps, startedAt + EXECUTION_BUDGET_MS, claim)
  } catch (error) {
    if (error instanceof OutOfTime) void closeLateClaim(deps, claim, attemptId)

    return unconfirmed
  }
  if (!prior)
    return lostDecision(await deps.store.get(scope, review._id), decision.revision, startedAt)
  log('claimed', review._id, { decision: decision.decision })
  // The review this attempt won must be the one its message was built from.
  if (
    prior.snapshotHash !== review.snapshotHash ||
    digestOf(prior.content ?? null) !== digestOf(review.content)
  ) {
    await finish(deps, prior, attemptId, 'stale')

    return conflict('stale')
  }

  return execute(deps, prior, attemptId, body, startedAt)
}

export async function decideReview(
  deps: ReviewDeps,
  scope: ReviewScope,
  approvalId: string,
  raw: Uint8Array,
  options?: DecideOptions,
): Promise<DecisionResult> {
  const read = readDecision(raw)

  if (!read.ok) return { status: read.status, body: { code: read.code } }
  const { decision } = read
  const review = await deps.store.get(scope, approvalId)
  const now = deps.now()

  if (review?.status === 'pending' && review.expiresAt.getTime() <= now) {
    await deps.store.expirePending().catch(() => 0)
  }
  if (review?.status !== 'pending' || review.expiresAt.getTime() <= now) {
    return lostDecision(review, decision.revision, now)
  }
  if (review.revision !== decision.revision) return conflict('revision_mismatch')
  if (decision.decision !== 'reject') return approve(deps, scope, review, decision, options)
  let prior: GmailReview | null

  try {
    prior = await deps.store.claim({
      scope,
      id: approvalId,
      revision: decision.revision,
      proposalDigest: review.proposalDigest,
      to: 'rejected',
      attemptId: deps.newId(),
    })
  } catch {
    return unconfirmed
  }
  if (!prior) return lostDecision(await deps.store.get(scope, approvalId), decision.revision, now)
  log('rejected', approvalId)

  return { status: 200, body: { approvalId, status: 'rejected' } }
}
