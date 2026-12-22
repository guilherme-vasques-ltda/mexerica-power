// Project workflows (MEP-1389) as the server sends them: a sequence of stages a Bot runs in the
// project's conversation, with human approvals, gates and notices. Unknown fields are ignored.
export const WORKFLOW_STAGE_KINDS = [
  'agent_step',
  'gate_check',
  'human_approval',
  'notify',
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

type StageBase = { key: string; title: string; timeoutMinutes: number }
export type WorkflowStage =
  | (StageBase & { kind: 'agent_step'; instructions: string })
  | (StageBase & { kind: 'gate_check'; gate: Record<string, unknown> })
  | (StageBase & { kind: 'human_approval'; prompt: string; onReject?: string })
  | (StageBase & { kind: 'notify'; message: string })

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

export type WorkflowRun = {
  id: string
  projectId: string
  workflowId: string
  status: WorkflowRunStatus
  stageIndex: number
  attempt: number
  input: string | null
  lastOutput: string | null
  lastVerdict: WorkflowVerdict | null
  tokens: number
  reason: string | null
  /** What became of the agent step a cancel met; absent from older servers and other runs. */
  cancelledStage?: WorkflowCancelledStage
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
}
export type WorkflowTemplate = {
  id: string
  title: string
  stages: WorkflowTemplateStage[]
}

export type WorkflowList = { workflows: Workflow[]; runs: WorkflowRun[] }

export type WorkflowDraft = {
  name: string
  sessionId: string
  stages: WorkflowStage[]
  maxConcurrentRuns?: number
  maxAttemptsPerStage?: number
  maxTokensPerRun?: number
  enabled?: boolean
}

export type RunDecision = 'approve' | 'reject'

export type WorkflowsOperation =
  | { kind: 'workflows'; projectId: string }
  | { kind: 'workflowTemplates'; projectId: string }
  | { kind: 'createWorkflow'; projectId: string; draft: WorkflowDraft }
  | { kind: 'setWorkflowEnabled'; projectId: string; workflowId: string; enabled: boolean }
  | { kind: 'removeWorkflow'; projectId: string; workflowId: string }
  | { kind: 'startWorkflowRun'; projectId: string; workflowId: string; input?: string }
  | {
      kind: 'decideWorkflowRun'
      projectId: string
      runId: string
      decision: RunDecision
    }
  | { kind: 'pauseWorkflowRun'; projectId: string; runId: string }
  | { kind: 'resumeWorkflowRun'; projectId: string; runId: string }
  | { kind: 'cancelWorkflowRun'; projectId: string; runId: string }

const OPERATION_KINDS = new Set<string>([
  'workflows',
  'workflowTemplates',
  'createWorkflow',
  'setWorkflowEnabled',
  'removeWorkflow',
  'startWorkflowRun',
  'decideWorkflowRun',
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
const CANCELLED_STAGE = new Set<unknown>(WORKFLOW_CANCELLED_STAGES)

export const isWorkflowStageKind = (value: unknown): value is WorkflowStageKind => KIND.has(value)
export const isWorkflowRunStatus = (value: unknown): value is WorkflowRunStatus => STATUS.has(value)
export const isWorkflowCancelledStage = (value: unknown): value is WorkflowCancelledStage =>
  CANCELLED_STAGE.has(value)
export const isOpenRun = (status: WorkflowRunStatus): boolean =>
  (OPEN_RUN_STATUSES as readonly string[]).includes(status)
export const isWorkflowId = (value: unknown): value is string =>
  typeof value === 'string' && OBJECT_ID.test(value)
export const isWorkflowProjectId = (value: unknown): value is string =>
  typeof value === 'string' && PROJECT_ID.test(value)
