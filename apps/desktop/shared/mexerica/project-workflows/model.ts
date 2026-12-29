// Project workflows (MEP-1389) as the server sends them: a sequence of stages a Bot runs in the
// project's conversation, with human approvals, gates and notices. Unknown fields are ignored.
import type { ConfirmationReceipt, ConfirmationWait } from './confirmation.ts'
import type {
  RecoverAnswer,
  WorkflowFailure,
  WorkflowSetAside,
  WorkflowStepBot,
} from './recovery.ts'

export * from './confirmation.ts'
export * from './recovery.ts'

export const WORKFLOW_STAGE_KINDS = [
  'agent_step',
  'gate_check',
  'human_approval',
  'notify',
  'repair_action',
  'confirmation_wait',
] as const
export type WorkflowStageKind = (typeof WORKFLOW_STAGE_KINDS)[number]

export const WORKFLOW_RUN_STATUSES = [
  'queued',
  'running',
  'waiting_approval',
  'paused',
  'completed',
  'failed',
  'cancelled',
] as const
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number]

export const OPEN_RUN_STATUSES = ['queued', 'running', 'waiting_approval', 'paused'] as const

export const WORKFLOW_LIMITS = {
  name: 80,
  sessionId: 128,
  stageTitle: 80,
  instructions: 2_000,
  prompt: 500,
  message: 500,
  input: 4_000,
  maxConcurrentRuns: 10,
  maxAttemptsPerStage: 10,
  maxTokensPerRun: 1_000_000_000,
  timeoutMinutes: 1_440,
  approvalTimeoutMinutes: 30 * 24 * 60,
  maxStages: 12,
} as const

export const DEFAULT_CONCURRENT_RUNS = 2

/** What a repair stage may change, from the server's closed list. */
export const WORKFLOW_REPAIR_ACTIONS = ['automation_resume'] as const
export type WorkflowRepairAction = (typeof WORKFLOW_REPAIR_ACTIONS)[number]

type StageBase = { key: string; title: string; timeoutMinutes: number }
export type WorkflowStage =
  | (StageBase & { kind: 'agent_step'; instructions: string })
  | (StageBase & { kind: 'gate_check'; gate: Record<string, unknown> })
  | (StageBase & { kind: 'human_approval'; prompt: string; onReject?: string })
  | (StageBase & { kind: 'notify'; message: string })
  | (StageBase & { kind: 'repair_action'; action: WorkflowRepairAction })
  | (StageBase & { kind: 'confirmation_wait'; triggerId?: string; event?: string })
  /** A kind only a newer server knows: it is shown by its title and never sent back. */
  | (StageBase & { kind: 'unknown' })

export type Workflow = {
  id: string
  projectId: string
  name: string
  sessionId: string
  createdBy: string
  enabled: boolean
  revision: number
  maxConcurrentRuns: number
  maxAttemptsPerStage: number
  maxTokensPerRun: number | null
  stages: WorkflowStage[]
  createdAt: string
  updatedAt: string
}

export type WorkflowVerdictItem = { item: string; state: string; reason?: string }
export type WorkflowVerdictChange = {
  item: string
  from: string | null
  to: string | null
  kind: 'added' | 'removed' | 'changed' | 'unchanged'
}
export type WorkflowVerdictSnapshot = {
  recordedAt: string
  parse: 'ok' | 'contract_violation'
  outcome: string
  items: WorkflowVerdictItem[]
}
export type WorkflowVerdict = WorkflowVerdictSnapshot & {
  changes: WorkflowVerdictChange[]
  previous?: WorkflowVerdictSnapshot
}

export const WORKFLOW_CANCELLED_STAGES = [
  'not_started',
  'may_finish',
  'finished',
  'no_answer',
] as const
export type WorkflowCancelledStage = (typeof WORKFLOW_CANCELLED_STAGES)[number]

export const WORKFLOW_REPAIR_PHASES = [
  'awaiting',
  'refused',
  'executing',
  'uncertain',
  'watching',
  'confirmed',
  'unconfirmed',
  'broken',
  'failed',
  'unavailable',
  'undoing',
  'undone',
  'undo_blocked',
  'undo_failed',
] as const
export type WorkflowRepairPhase = (typeof WORKFLOW_REPAIR_PHASES)[number]

/** The automation as it was before the change. An approval is good for this `version` only. */
export type WorkflowRepairPreview = {
  version: number
  name: string
  failures: number
  stoppedAt: string | null
  lastGoodRunAt: string | null
}
export type WorkflowRepairStep = {
  stageKey: string
  phase: WorkflowRepairPhase
  /** Null for everyone but the owner of the automation. */
  preview: WorkflowRepairPreview | null
  approvedAt: string | null
  proofAt: string | null
  undoneAt: string | null
}
export type WorkflowRepair = {
  mine: boolean
  steps: WorkflowRepairStep[]
  choices: RunDecision[]
}

export type StoppedAutomation = {
  id: string
  name: string
  failures: number
  stoppedAt: string | null
}

export type QueueWait = 'team_capacity' | 'workflow_capacity'

export type WorkflowReceipt = { stageKey: string; at: string } & (
  { status: 'recorded'; output: string } | { status: 'withheld' | 'empty'; output: null }
)

export type WorkflowRun = {
  id: string
  projectId: string
  workflowId: string
  /** Missing on older servers. An empty array means the original steps could not be read. */
  workflowRevision?: number
  stages?: WorkflowStage[]
  receipts?: WorkflowReceipt[]
  confirmationRequest?: string
  confirmationWait?: ConfirmationWait
  confirmationHistory?: ConfirmationReceipt[]
  status: WorkflowRunStatus
  queueWait?: QueueWait
  stageIndex: number
  attempt: number
  input: string | null
  lastOutput: string | null
  lastVerdict: WorkflowVerdict | null
  tokens: number
  reason: string | null
  /** What became of the agent step a cancel met; absent from older servers and other runs. */
  cancelledStage?: WorkflowCancelledStage
  /** Only on a run that repairs an automation. */
  repair?: WorkflowRepair
  /** Only while an agent step that failed waits for a person; absent from older servers. */
  failure?: WorkflowFailure
  setAside?: WorkflowSetAside[]
  stepBots?: WorkflowStepBot[]
  queuedAt: string
  stageStartedAt: string
  stageDeadlineAt: string | null
  endedAt: string | null
  createdAt: string
  updatedAt: string
}

export type WorkflowTemplateStage = {
  key: string
  title: string
  kind: WorkflowStageKind
  timeoutMinutes: number
  action?: WorkflowRepairAction
}
export type WorkflowTemplate = {
  id: string
  title: string
  stages: WorkflowTemplateStage[]
}

export type WorkflowList = {
  workflows: Workflow[]
  runs: WorkflowRun[]
  unreadableWorkflows: number
}

export type WorkflowDraft = {
  name: string
  sessionId: string
  stages: WorkflowStage[]
  maxConcurrentRuns?: number
  maxAttemptsPerStage?: number
  maxTokensPerRun?: number
  enabled?: boolean
}

export const RUN_DECISIONS = ['approve', 'reject', 'undo', 'keep'] as const
export type RunDecision = (typeof RUN_DECISIONS)[number]

export type WorkflowsOperation =
  | { kind: 'workflows'; projectId: string }
  | { kind: 'workflowTemplates'; projectId: string }
  | { kind: 'createWorkflow'; projectId: string; draft: WorkflowDraft }
  | { kind: 'setWorkflowEnabled'; projectId: string; workflowId: string; enabled: boolean }
  | { kind: 'removeWorkflow'; projectId: string; workflowId: string }
  | { kind: 'stoppedAutomations'; projectId: string }
  | {
      kind: 'startWorkflowRun'
      projectId: string
      workflowId: string
      input?: string
      automationId?: string
      confirmationRequest?: string
    }
  | {
      kind: 'decideWorkflowRun'
      projectId: string
      runId: string
      decision: RunDecision
      version?: number
    }
  | ({ kind: 'recoverWorkflowRun'; projectId: string; runId: string } & RecoverAnswer)
  | { kind: 'pauseWorkflowRun'; projectId: string; runId: string }
  | { kind: 'resumeWorkflowRun'; projectId: string; runId: string }
  | { kind: 'cancelWorkflowRun'; projectId: string; runId: string }

const OPERATION_KINDS = new Set<string>([
  'workflows',
  'workflowTemplates',
  'createWorkflow',
  'setWorkflowEnabled',
  'removeWorkflow',
  'stoppedAutomations',
  'startWorkflowRun',
  'decideWorkflowRun',
  'recoverWorkflowRun',
  'pauseWorkflowRun',
  'resumeWorkflowRun',
  'cancelWorkflowRun',
])

export const isWorkflowsOperation = (
  op: { kind?: unknown } | null | undefined,
): op is WorkflowsOperation => typeof op?.kind === 'string' && OPERATION_KINDS.has(op.kind)

const PROJECT_ID = /^[a-f0-9-]{36}$/u
const OBJECT_ID = /^[a-f0-9]{24}$/u
const KIND = new Set<unknown>(WORKFLOW_STAGE_KINDS)
const STATUS = new Set<unknown>(WORKFLOW_RUN_STATUSES)
const REPAIR_ACTION = new Set<unknown>(WORKFLOW_REPAIR_ACTIONS)
const REPAIR_PHASE = new Set<unknown>(WORKFLOW_REPAIR_PHASES)
const DECISION = new Set<unknown>(RUN_DECISIONS)
const CANCELLED_STAGE = new Set<unknown>(WORKFLOW_CANCELLED_STAGES)

export const isWorkflowStageKind = (value: unknown): value is WorkflowStageKind => KIND.has(value)
export const isWorkflowRunStatus = (value: unknown): value is WorkflowRunStatus => STATUS.has(value)
export const isWorkflowCancelledStage = (value: unknown): value is WorkflowCancelledStage =>
  CANCELLED_STAGE.has(value)
export const isWorkflowRepairAction = (value: unknown): value is WorkflowRepairAction =>
  REPAIR_ACTION.has(value)
export const isWorkflowRepairPhase = (value: unknown): value is WorkflowRepairPhase =>
  REPAIR_PHASE.has(value)
export const isRunDecision = (value: unknown): value is RunDecision => DECISION.has(value)
export const isOpenRun = (status: WorkflowRunStatus): boolean =>
  (OPEN_RUN_STATUSES as readonly string[]).includes(status)
export const isWorkflowId = (value: unknown): value is string =>
  typeof value === 'string' && OBJECT_ID.test(value)
export const isWorkflowProjectId = (value: unknown): value is string =>
  typeof value === 'string' && PROJECT_ID.test(value)
