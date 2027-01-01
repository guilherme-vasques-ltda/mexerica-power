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

export const CONFIRMATION_INSTRUCTION_LIMIT = 300

export type ConfirmationStageFields = { triggerId?: string; event?: string; instruction?: string }

/** A public address the server will check again; this only spares a round trip. */
export function isConfirmationLink(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return false
  const url = new URL(value)

  return url.protocol === 'https:' && !url.username && !url.password
}

export type StartRunOperation = {
  kind: 'startWorkflowRun'
  projectId: string
  workflowId: string
  expectedRevision?: number
  input?: string
  automationId?: string
  automationRevision?: number
  confirmationRequest?: string
  confirmationLink?: string
}

/** One wait the signed-in person follows in the chat their workflow belongs to (MEP-2636). */
export type FollowedConfirmation = {
  runId: string
  projectId: string
  stageTitle: string
  workflowName: string
  source: string | null
  instruction: string | null
  link: string | null
  reference: string
  deadline: string | null
  status: (typeof CONFIRMATION_WAIT_STATUSES)[number] | 'used'
  nextStage: string | null
}

export type ConfirmationWaitsOperation = { kind: 'confirmationWaits'; sessionId: string }
