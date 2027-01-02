import type { Workflow, WorkflowDraft, WorkflowRun } from './model.ts'

export type WorkflowList = {
  workflows: Workflow[]
  runs: WorkflowRun[]
  unreadableWorkflows: number
  /** A start may carry a confirmation link; absent from older servers. */
  confirmationFollow?: true
  library?: { canEdit: boolean }
}

export type LibraryEdit = { revision: number; draft: WorkflowDraft }
