import type { CorrectionAction } from './correction.ts'
import type { LibraryEdit } from './library.ts'
import type { RunDecision, WorkflowDraft } from './model.ts'
import type { HandoffPreviewRequest, RecoverAnswer } from './recovery.ts'

export type WorkflowsOperation =
  | { kind: 'workflows'; projectId: string }
  | { kind: 'workflowTemplates'; projectId: string }
  | { kind: 'createWorkflow'; projectId: string; draft: WorkflowDraft }
  | ({ kind: 'saveWorkflowDraft'; projectId: string; workflowId: string } & LibraryEdit)
  | {
      kind: 'setWorkflowEnabled'
      projectId: string
      workflowId: string
      enabled: boolean
      expectedRevision?: number
    }
  | { kind: 'removeWorkflow'; projectId: string; workflowId: string }
  | ({ kind: 'workflowCorrection'; projectId: string; workflowId: string } & CorrectionAction)
  | { kind: 'stoppedAutomations'; projectId: string }
  | {
      kind: 'startWorkflowRun'
      projectId: string
      workflowId: string
      expectedRevision?: number
      input?: string
      automationId?: string
      automationRevision?: number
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
  | ({ kind: 'previewWorkflowHandoff'; projectId: string; runId: string } & HandoffPreviewRequest)
  | { kind: 'pauseWorkflowRun'; projectId: string; runId: string }
  | { kind: 'resumeWorkflowRun'; projectId: string; runId: string }
  | { kind: 'cancelWorkflowRun'; projectId: string; runId: string }

const OPERATION_KINDS = new Set<string>([
  'workflows',
  'workflowTemplates',
  'createWorkflow',
  'setWorkflowEnabled',
  'saveWorkflowDraft',
  'removeWorkflow',
  'workflowCorrection',
  'stoppedAutomations',
  'startWorkflowRun',
  'decideWorkflowRun',
  'recoverWorkflowRun',
  'previewWorkflowHandoff',
  'pauseWorkflowRun',
  'resumeWorkflowRun',
  'cancelWorkflowRun',
])

export const isWorkflowsOperation = (
  op: { kind?: unknown } | null | undefined,
): op is WorkflowsOperation => typeof op?.kind === 'string' && OPERATION_KINDS.has(op.kind)
