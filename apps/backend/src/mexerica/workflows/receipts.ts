// One receipt per completed Bot step, on the run itself so it shares the run's lifetime.
import type { RunState } from './machine'
import type { StageOutcome } from './policy'
import type { WorkflowRun } from './store'

export type StageReceipt = {
  stageKey: string
  at: Date
  status: 'recorded' | 'withheld' | 'empty'
  output: string | null
}

// The list can hold hundreds of runs. Keep a short excerpt, and make any cut visible.
const MAX_EXCERPT = 512

function excerpt(text: string) {
  if (text.length <= MAX_EXCERPT) return text
  const end = MAX_EXCERPT - 1
  const splitPair = (text.codePointAt(end - 1) ?? 0) > 0xffff

  return `${text.slice(0, splitPair ? end - 1 : end)}…`
}

/** Sending a workflow back for changes invalidates every receipt from the target onward. */
export function receiptsBefore(run: WorkflowRun, index: number) {
  const earlier = new Set(run.definitionSnapshot.stages.slice(0, index).map((stage) => stage.key))

  return (run.receipts ?? []).filter((row) => earlier.has(row.stageKey))
}

/** Only an accepted advance is a result. An answer that hits the token cap can still fail. */
export function recordStep(
  run: WorkflowRun,
  next: RunState,
  outcome: StageOutcome,
  summary: string | null | undefined,
  at: Date,
): StageReceipt[] | undefined {
  const stage = run.definitionSnapshot.stages[run.stageIndex]

  if (
    stage?.kind !== 'agent_step' ||
    outcome !== 'advance' ||
    (next.stageIndex <= run.stageIndex && next.status !== 'completed')
  )
    return undefined
  const text = summary?.trim()
  const absent = summary === null ? 'withheld' : 'empty'
  const receipt: StageReceipt = {
    stageKey: stage.key,
    at,
    status: text ? 'recorded' : absent,
    output: text ? excerpt(text) : null,
  }

  return [...receiptsBefore(run, run.stageIndex), receipt]
}
