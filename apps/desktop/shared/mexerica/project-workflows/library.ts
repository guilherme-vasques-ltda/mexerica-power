import type { Workflow, WorkflowDraft, WorkflowRun } from './model.ts'

export type WorkflowList = {
  workflows: Workflow[]
  runs: WorkflowRun[]
  unreadableWorkflows: number
  library?: { canEdit: boolean }
}

export type LibraryEdit = { revision: number; draft: WorkflowDraft }
