import type { ObjectId } from 'mongodb'

export const WRITE_STEP_GUARDS_COLLECTION = 'mexerica_write_step_guards'

export const MAX_OPEN_STEPS_PER_SESSION = 64
export const MAX_DOUBTS_PER_SESSION = 16
export const MAX_PROMPT_DOUBTS = 10
export const MAX_DISPLAY_NAME_CHARS = 120
export const MAX_ARG_SUMMARY_CHARS = 400
export const MAX_INPUT_BUDGET_BYTES = 32_768
export const MAX_JSON_DEPTH = 16
export const DOUBT_TTL_MS = 24 * 60 * 60 * 1000
export const CLOSED_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type WriteStepState = 'waiting_approval' | 'open' | 'doubt' | 'closed' | 'settled'

export type WriteDoubtReason =
  | 'timeout'
  | 'stall'
  | 'disconnect'
  | 'restart'
  | 'cancelled'
  | 'error'
  | 'connector_outcome_unknown'
  | 'crash_or_restart'

export type WriteDoubtSettlement =
  'redone_by_user' | 'rejected_by_user' | 'verified_not_retried' | 'expired'

export type WriteStepGuardDoc = {
  _id?: ObjectId
  teamId: string
  sessionId: string
  toolCallId: string
  turnKey: string
  canonicalTool: string
  displayName: string
  toolKind?: string
  inputHash: string
  argSummary: string
  state: WriteStepState
  startedAt: Date
  updatedAt: Date
  doubtReason?: WriteDoubtReason
  doubtedAt?: Date
  readVerifiedInTurnKey?: string
  readVerifiedAt?: Date
  readVerifiedByTool?: string
  settledAt?: Date
  settlement?: WriteDoubtSettlement
  settledByUserId?: string
  expiresAt?: Date
}

export type WriteDoubtSummary = {
  id: string
  canonicalTool: string
  displayName: string
  toolKind?: string
  inputHash: string
  argSummary: string
  startedAt: Date
  doubtReason: WriteDoubtReason
  doubtedAt: Date
  readVerifiedInTurnKey?: string
}
