// Structured results a workflow run stores for its checks and agent steps.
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

export type WorkflowReceipt = { stageKey: string; at: string } & (
  | { status: 'recorded'; output: string; guidedRetry?: true }
  | { status: 'withheld' | 'empty'; output: null }
)
