import type { ObjectId } from 'mongodb'

export const REJECTION_REASONS = [
  'unsafe_preview',
  'offensive_content',
  'private_information',
] as const
export const UNSAFE_PREVIEW = REJECTION_REASONS[0]
export type RejectionReason = (typeof REJECTION_REASONS)[number]

export type ReviewState<T> = {
  id: ObjectId
  submittedAt: Date
} & (
  | { status: 'pending'; candidate: T }
  | { status: 'approved'; decidedAt: Date }
  | { status: 'rejected'; decidedAt: Date; reason: RejectionReason }
)

export function reviewSummary(review: ReviewState<unknown> | undefined) {
  if (!review) return {}

  return {
    review: {
      status: review.status,
      ...(review.status === 'rejected' ? { reason: review.reason } : {}),
    },
  }
}

export function reviewed(
  { id, submittedAt }: ReviewState<unknown>,
  reason: RejectionReason | undefined,
  decidedAt: Date,
): ReviewState<never> {
  return reason === undefined
    ? { id, submittedAt, status: 'approved', decidedAt }
    : { id, submittedAt, status: 'rejected', decidedAt, reason }
}
