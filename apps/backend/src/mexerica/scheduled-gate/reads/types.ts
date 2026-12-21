// Mexerica (MEP-1574, slice 7): a scheduled gate made of declarative reads. Each step is one entry of
// a closed list; the server evaluates it with its own code. Nothing the person or a Bot writes is run.
import type { GateOwnerConsent } from '../types'

export const READS_MAX_STEPS = 4
export const READS_DEFAULT_TIMEOUT_MS = 5_000
export const READS_MIN_TIMEOUT_MS = 1_000
export const READS_MAX_TIMEOUT_MS = 15_000
export const READS_MAX_COUNT = 200
export const READS_MAX_CATEGORY_LENGTH = 40
export const READS_MAX_ID_LENGTH = 128
export const READS_STATE_MAX_BYTES = 512
export const READS_STATE_FIELD_MAX_LENGTH = 40
export const READS_ERRORS_BEFORE_PAUSE = 3
export const READS_STATE_TTL_MS = 180 * 86_400_000

export const TASK_STATUSES = ['open', 'completed', 'archived', 'missing'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

/** New messages people wrote in one of the owner's own conversations since the last check. */
export type ConversationNewMessagesStep = {
  op: 'conversation_new_messages'
  sessionId: string
  /** Matches when the new count is greater than this. Defaults to 0. */
  greaterThan?: number
}

/** Notes of the owner added or edited since the last check, optionally in one category. */
export type NotesChangedStep = {
  op: 'notes_changed'
  category?: string
  greaterThan?: number
}

/** One of the owner's own tasks changed status since the last check, optionally to one status. */
export type TaskStatusStep = {
  op: 'task_status'
  taskId: string
  to?: TaskStatus
}

export type ReadsStep = ConversationNewMessagesStep | NotesChangedStep | TaskStatusStep
export type ReadsOp = ReadsStep['op']
export const READS_OPS: readonly ReadsOp[] = [
  'conversation_new_messages',
  'notes_changed',
  'task_status',
]

export type ReadsGate = {
  kind: 'reads'
  steps: ReadsStep[]
  /** `any` (default): one matching step wakes the Bot. `all`: every step must match. */
  combine?: 'any' | 'all'
  timeoutMs?: number
  ownerConsent: GateOwnerConsent
}

/** What a step remembers between runs: a cursor (time) or the last value seen. Small and fixed. */
export type ReadsStepState = { cursor?: string; value?: string }
export type ReadsGateStateRecord = Record<string, ReadsStepState>

export type ReadsReason =
  | 'condition_met'
  | 'no_change'
  | 'baseline_recorded'
  | 'reads_gates_disabled'
  | 'owner_consent_missing'
  | 'owner_consent_revoked'
  | 'destination_shared'
  | 'source_inactive'
  | 'team_missing'
  | 'invalid_gate'
  | 'target_not_accessible'
  | 'area_disabled'
  | 'read_failed'
  | 'timeout'
  | 'busy'
  | 'unsupported_source'
  | 'state_error'
  | 'state_too_large'
