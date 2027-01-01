import { z } from 'zod'

export const CONFIRMATION_KIND = 'confirmation_wait'
export const CONFIRMATION_TYPE = 'mexerica.workflow.confirmation.v1'
export const CONFIRMATION_REASON = 'confirmation_deadline'
export const CONFIRMATION_DEADLINE_SENDER = 'mexerica:workflow:confirmation-deadline'
export const CONFIRMATION_DEADLINE_ID_PREFIX = 'workflow-confirmation-deadline:'
export const CONFIRMATION_DEADLINE_ID_PATTERN = new RegExp(`^${CONFIRMATION_DEADLINE_ID_PREFIX}`)
export const CONFIRMATION_REVIEW = 'confirmation_needs_review'
export const CONFIRMATION_HISTORY_LIMIT = 100
export const MAX_CONFIRMATION_INSTRUCTION = 300
export const MAX_CONFIRMATION_LINK = 2048

export const confirmationReference = z.string().regex(/^[\w.:-]{1,80}$/u)
export const confirmationSourceId = z.string().regex(/^[a-f0-9]{24}$/u)

export const confirmationNotice = z
  .object({
    type: z.literal(CONFIRMATION_TYPE),
    deliveryId: confirmationReference,
    event: confirmationReference,
    request: confirmationReference,
    runId: confirmationSourceId,
    stageKey: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/u),
    attempt: z.number().int().nonnegative().optional(),
    round: z.number().int().nonnegative().optional(),
    expiresAt: z.iso.datetime(),
  })
  .strict()

export type ConfirmationNotice = z.infer<typeof confirmationNotice>
export type ConfirmationReceiptStatus =
  'received' | 'used' | 'needs_review' | 'request_mismatch' | 'expired' | 'closed_attempt'

export type ConfirmationReceipt = {
  deliveryId: string
  stageKey: string
  attempt?: number
  round?: number
  status: ConfirmationReceiptStatus
  receivedAt: Date
  expiresAt: Date
  sourceRevision: number
  usedAt?: Date
  review?: { attempt: number; round: number }
}

export function receiptFitsWait(
  row: ConfirmationReceipt,
  run: { attempt: number; round?: number; stageStartedAt: Date; stageDeadlineAt?: Date },
  stageKey: string,
): boolean {
  return (
    row.stageKey === stageKey &&
    row.attempt === run.attempt &&
    row.round === (run.round ?? 0) &&
    row.status === 'received' &&
    row.expiresAt > run.stageStartedAt &&
    (!run.stageDeadlineAt || row.receivedAt < run.stageDeadlineAt)
  )
}

export function needsConfirmationReview(
  row: ConfirmationReceipt,
  run: { attempt: number; round?: number },
  stageKey: string,
  now: Date,
  sourceRevision: number | undefined,
): boolean {
  return (
    row.stageKey === stageKey &&
    row.sourceRevision === sourceRevision &&
    row.expiresAt > now &&
    row.status === 'needs_review' &&
    row.review?.attempt === run.attempt &&
    row.review.round === (run.round ?? 0)
  )
}
