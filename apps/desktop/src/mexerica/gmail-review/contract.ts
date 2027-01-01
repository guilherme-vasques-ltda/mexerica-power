// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Gmail review (MEP-805) as the server sends it. Everything from the server is
// checked here before the panel shows it; a server that answers in another shape is
// treated as one without the feature, and the panel stops asking.
import { isRouteNotFound, parseAtlasError } from '../../api/errors.ts'

export type RecipientSource = {
  message: boolean
  outside?: 'mail' | 'page' | 'file' | 'service'
}

export type PendingReview = {
  approvalId: string
  kind: 'gmail.send.v1'
  revision: string
  expiresAt: string
  from: string
  to: string
  recipientSource?: RecipientSource
  subject: string
  body: string
  /** Immutable provenance footer always appended on send (MEP-900). */
  provenanceStamp?: string
  status: 'pending'
}

export type ReviewStatus =
  'executing' | 'sent' | 'rejected' | 'stale' | 'expired' | 'failed_before_send' | 'unknown'

export type ReviewReceipt = { approvalId: string; status: ReviewStatus; at: string; code: string }

export type ReviewList = {
  version: 1 | 2
  enabled: boolean
  pending: PendingReview[]
  nextCursor: string | null
  receipts: ReviewReceipt[]
}

export type ReviewDecision =
  | { revision: string; decision: 'reject' }
  | { revision: string; decision: 'allow' }
  | { revision: string; decision: 'edit_allow'; edit: { subject: string; body: string } }

export type DecisionOutcome = { approvalId: string; status: 'sent' | 'rejected' | 'unknown' }

const STATUSES = new Set<string>([
  'executing',
  'sent',
  'rejected',
  'stale',
  'expired',
  'failed_before_send',
  'unknown',
])
const ID = /^[A-Za-z0-9-]{1,64}$/u
const REVISION = /^[A-Za-z0-9._:-]{1,100}$/u

export const reviewIdOk = (id: unknown): id is string => typeof id === 'string' && ID.test(id)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string'
const date = (value: unknown): value is string => text(value) && !Number.isNaN(Date.parse(value))

// Older servers omit this evidence. Unrecognized evidence must never hide a review
// or let untrusted strings appear in the address source.
function sourceOf(value: unknown): RecipientSource | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value) || typeof value.message !== 'boolean') return { message: false }
  const { message, outside } = value

  if (outside === undefined) return { message }
  if (outside === 'mail' || outside === 'page' || outside === 'file' || outside === 'service')
    return { message, outside }

  return { message: false }
}

export function parsePendingReview(value: unknown): PendingReview | null {
  if (!isRecord(value)) return null
  const {
    approvalId,
    kind,
    revision,
    expiresAt,
    from,
    to,
    subject,
    body,
    provenanceStamp,
    status,
  } = value

  if (
    !reviewIdOk(approvalId) ||
    kind !== 'gmail.send.v1' ||
    !text(revision) ||
    !REVISION.test(revision) ||
    !date(expiresAt) ||
    !text(from) ||
    !text(to) ||
    !text(subject) ||
    !text(body) ||
    (provenanceStamp !== undefined && !text(provenanceStamp)) ||
    status !== 'pending'
  ) {
    return null
  }

  const recipientSource = sourceOf(value.recipientSource)

  return {
    ...(recipientSource ? { recipientSource } : {}),
    approvalId,
    kind,
    revision,
    expiresAt,
    from,
    to,
    subject,
    body,
    ...(provenanceStamp ? { provenanceStamp } : {}),
    status,
  }
}

export function parseReceipt(value: unknown): ReviewReceipt | null {
  if (!isRecord(value)) return null
  const { approvalId, status, at, code } = value

  if (
    !reviewIdOk(approvalId) ||
    !text(status) ||
    !STATUSES.has(status) ||
    !date(at) ||
    !text(code)
  ) {
    return null
  }

  return { approvalId, status: status as ReviewStatus, at, code }
}

export function parseReviewList(value: unknown): ReviewList | null {
  if (
    !isRecord(value) ||
    (value.version !== 1 && value.version !== 2) ||
    typeof value.enabled !== 'boolean'
  ) {
    return null
  }
  const { pending, receipts, nextCursor } = value

  if (!Array.isArray(pending) || !Array.isArray(receipts)) return null
  if (nextCursor !== null && !text(nextCursor)) return null
  const shown = pending.map(parsePendingReview)
  const done = receipts.map(parseReceipt)

  if (shown.includes(null) || done.includes(null)) return null

  return {
    version: value.version,
    enabled: value.enabled,
    pending: shown as PendingReview[],
    nextCursor,
    receipts: done as ReviewReceipt[],
  }
}

/** One review: pending in full, or a receipt with no message text. */
export const parseReviewState = (value: unknown): PendingReview | ReviewReceipt | null =>
  parsePendingReview(value) ?? parseReceipt(value)

export function parseDecisionOutcome(value: unknown): DecisionOutcome | null {
  if (!isRecord(value) || !reviewIdOk(value.approvalId)) return null
  const { status } = value

  return status === 'sent' || status === 'rejected' || status === 'unknown'
    ? { approvalId: value.approvalId, status }
    : null
}

/** The decision for what the person chose, built field by field: nothing else goes. */
export function decisionFor(
  review: Pick<PendingReview, 'revision'>,
  choice: 'reject' | 'allow' | { subject: string; body: string },
): ReviewDecision {
  if (choice === 'reject' || choice === 'allow') {
    return { revision: review.revision, decision: choice }
  }

  return {
    revision: review.revision,
    decision: 'edit_allow',
    edit: { subject: choice.subject, body: choice.body },
  }
}

/** A decision rebuilt from untrusted input (the IPC boundary), or null. */
export function checkedDecision(value: unknown): ReviewDecision | null {
  if (!isRecord(value) || !text(value.revision) || !REVISION.test(value.revision)) return null
  const keys = Object.keys(value)
    .sort((a, b) => a.localeCompare(b))
    .join(',')

  if ((value.decision === 'reject' || value.decision === 'allow') && keys === 'decision,revision') {
    return decisionFor(value as { revision: string }, value.decision)
  }
  const { edit } = value

  if (
    value.decision !== 'edit_allow' ||
    keys !== 'decision,edit,revision' ||
    !isRecord(edit) ||
    Object.keys(edit)
      .sort((a, b) => a.localeCompare(b))
      .join(',') !== 'body,subject' ||
    !text(edit.subject) ||
    !text(edit.body)
  ) {
    return null
  }

  return decisionFor(value as { revision: string }, { subject: edit.subject, body: edit.body })
}

export type Refusal = {
  code: string
  field?: 'subject' | 'body' | 'edit' | 'recipient_email'
  problem?: 'empty' | 'too_long' | 'forbidden_character' | 'invalid_address' | 'unchanged'
}

const PROBLEMS = new Set([
  'empty',
  'too_long',
  'forbidden_character',
  'invalid_address',
  'unchanged',
])

/** What a refused decision says, without its free text. */
export function reviewRefusal(error: unknown): Refusal {
  const { code, details } = parseAtlasError(error)
  const info = isRecord(details) ? details : {}
  const field = info.field

  return {
    code: code ?? 'network',
    ...(field === 'subject' || field === 'body' || field === 'edit' || field === 'recipient_email'
      ? { field }
      : {}),
    ...(text(info.problem) && PROBLEMS.has(info.problem)
      ? { problem: info.problem as NonNullable<Refusal['problem']> }
      : {}),
  }
}

/** A server that does not offer the review answers these; the panel then stops asking. */
export const reviewUnsupported = (error: unknown) => {
  const parsed = parseAtlasError(error)

  return isRouteNotFound(parsed) || parsed.code === 'session_required'
}
