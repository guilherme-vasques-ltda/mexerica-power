// Workflows (MEP-1389): definitions, stages and validation. Pure: no clock, no storage.
import type { RepairActionCode, RepairDecision } from './repair/types'
import type { ScheduledGate } from '@/mexerica/scheduled-gate'
import type { ObjectId } from 'mongodb'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** The Bot tool that says how an agent step ended. */
export const STAGE_REPORT_TOOL = 'workflow_stage_report'

export const MAX_STAGES = 12
export const MAX_NAME = 80
export const MAX_TITLE = 80
export const MAX_PROMPT = 500
export const MAX_MESSAGE = 500
export const MAX_INPUT = 4000
export const MAX_OUTPUT = 4000
export const MAX_SESSION = 128
export const MAX_HISTORY = 50
export const MAX_COMPLETED_EFFECTS = 100
export const MAX_CONCURRENT_RUNS = 10
export const MAX_ATTEMPTS_PER_STAGE = 10
export const MAX_TOKENS_PER_RUN = 1_000_000_000
export const DEFAULT_CONCURRENT_RUNS = 2
export const DEFAULT_ATTEMPTS_PER_STAGE = 3
export const MAX_RUNNING_PER_TEAM = 10
export const MAX_OPEN_RUNS_PER_WORKFLOW = 20
export const MAX_TIMEOUT_MINUTES = 1440
export const MAX_APPROVAL_TIMEOUT_MINUTES = 30 * 24 * 60
export const ENDED_RETENTION_MS = 30 * DAY
export const GATE_POLL_MS = 5 * MINUTE

export const STAGE_KEY = /^[a-z0-9][a-z0-9_-]{0,31}$/u

/** A new kind needs an entry here, its default timeout, its fields in `parseStage` (definition-input.ts) and its runner. */
export const STAGE_KINDS = [
  'agent_step',
  'gate_check',
  'human_approval',
  'confirmation_wait',
  'notify',
  'repair_action',
] as const
export type StageKind = (typeof STAGE_KINDS)[number]

export const DEFAULT_TIMEOUT_MINUTES: Record<StageKind, number> = {
  agent_step: 60,
  gate_check: 5,
  human_approval: 1440,
  confirmation_wait: 60,
  notify: 5,
  repair_action: 5,
}

export type StageOutcome = 'advance' | 'retry' | 'block' | 'fail' | 'wait'
export type Decision = 'approve' | 'reject' | 'cancel'
/** How a person goes on after a failed agent step; ending the run is the usual cancel. */
export const RECOVER_CHOICES = ['retry', 'handoff', 'skip', 'confirm'] as const
export type RecoverChoice = (typeof RECOVER_CHOICES)[number]
export type RunStatus =
  'queued' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled'

export const OPEN_RUN_STATUSES: readonly RunStatus[] = [
  'queued',
  'running',
  'waiting_approval',
  'paused',
]

type StageBase = {
  key: string
  title: string
  timeoutMinutes: number
}

export type AgentStepStage = StageBase & { kind: 'agent_step'; instructions: string }
export type GateCheckStage = StageBase & { kind: 'gate_check'; gate: ScheduledGate }
export type HumanApprovalStage = StageBase & {
  kind: 'human_approval'
  prompt: string
  onReject?: string
}
export type ConfirmationStage = StageBase & {
  kind: 'confirmation_wait'
  triggerId: string
  event: string
}
export type NotifyStage = StageBase & { kind: 'notify'; message: string }
/** Only a code of the server's closed list: it carries no command, target or text of a Bot. */
export type RepairActionStage = StageBase & { kind: 'repair_action'; action: RepairActionCode }
export type StageDef =
  | AgentStepStage
  | GateCheckStage
  | HumanApprovalStage
  | ConfirmationStage
  | NotifyStage
  | RepairActionStage

export type WorkflowDefinition = {
  _id: ObjectId
  teamId: string
  projectId: string
  sessionId: string
  name: string
  createdBy: string
  stages: StageDef[]
  maxConcurrentRuns: number
  maxAttemptsPerStage: number
  maxTokensPerRun?: number
  enabled: boolean
  reviewedDraft?: boolean
  revision: number
  createdAt: Date
  updatedAt: Date
}

export type WorkflowInput = {
  name: string
  stages: StageDef[]
  maxConcurrentRuns: number
  maxAttemptsPerStage: number
  maxTokensPerRun?: number
  enabled: boolean
}

export type RunHistoryEntry = {
  at: Date
  from: RunStatus
  to: RunStatus
  stageKey?: string
  outcome?: StageOutcome
  decision?: Decision | RepairDecision | RecoverChoice
  by?: string
}

/** The agent step a cancel met: until `settled` its Bot may still finish, or stay silent past `until`. */
export type CancelledStage = {
  effectKey: string
  until: Date
  settled?: 'not_started' | 'finished'
}

/** Why the current agent step failed. `said` is what its Bot reported, when it reported anything. */
export type StageFailure = {
  stageKey: string
  cause: 'attempts_exhausted' | 'no_answer' | 'interrupted' | 'reported' | 'bot_missing'
  said?: string
  at: Date
}

/** A bounded report carried only into the next wake-up of the same step. */
export type RetryContext = {
  sessionId: string
  userId: string
  effectKey: string
  said: string
  /** Null means every teammate could read the source when this report was carried. */
  readers: string[] | null
}

/** A failed step the run went past because a person said so, never because its Bot finished. */
export type SetAside = {
  stageKey: string
  choice: Exclude<RecoverChoice, 'retry' | 'handoff'>
  by: string
  at: Date
}

/** The Bot a person handed one step to: a conversation of their own, for that step of that run. */
export type StepBot = {
  stageKey: string
  sessionId: string
  userId: string
  at: Date
}

export { MAX_INSTRUCTIONS, MAX_STAGE_PROMPT, stagePrompt } from './stage-prompt'
