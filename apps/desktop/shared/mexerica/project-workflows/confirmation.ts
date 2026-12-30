const REFERENCE = /^[\w.:-]{1,80}$/u

export const isConfirmationReference = (value: unknown): value is string =>
  typeof value === 'string' && REFERENCE.test(value)

export const CONFIRMATION_WAIT_STATUSES = [
  'waiting',
  'received',
  'expired',
  'paused',
  'needs_review',
] as const

export const CONFIRMATION_RECEIPT_STATUSES = [
  'received',
  'used',
  'needs_review',
  'request_mismatch',
  'expired',
  'closed_attempt',
] as const

export type ConfirmationWait = {
  stageKey: string
  attempt: number
  round: number
  status: (typeof CONFIRMATION_WAIT_STATUSES)[number]
  version?: number
  canSkip?: boolean
}

export type ConfirmationReceipt = {
  stageKey: string
  attempt: number | null
  round: number | null
  status: (typeof CONFIRMATION_RECEIPT_STATUSES)[number]
  receivedAt: string
  usedAt: string | null
}
