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

export type WorkflowProofOrigin = { stageKey: string; attempt: number; round: number }
type Completion = 'confirmed' | 'late'
type ReceiptStatus = 'recorded' | 'withheld' | 'empty'

export type WorkflowProof =
  | (WorkflowProofOrigin & { status: ReceiptStatus; completion?: Completion })
  | { stageKey: string; status: 'missing' | 'skipped' | 'unverified' }

export type WorkflowReceipt = {
  stageKey: string
  attempt?: number
  round?: number
  completion?: Completion
  at: string
} & (
  | { status: 'recorded'; output: string; guidedRetry?: true; salesCorrection?: true }
  | { status: 'withheld' | 'empty'; output: null }
)

export function receiptMatchesProof(proof: WorkflowProof | null | undefined, row: WorkflowReceipt) {
  return (
    proof !== null &&
    proof !== undefined &&
    'attempt' in proof &&
    row.stageKey === proof.stageKey &&
    row.attempt === proof.attempt &&
    row.round === proof.round &&
    row.status === proof.status &&
    row.completion === proof.completion
  )
}
