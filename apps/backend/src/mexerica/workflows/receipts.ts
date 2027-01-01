// One receipt per completed Bot step, on the run itself so it shares the run's lifetime.
import type { RunState } from './machine'
import type { StageOutcome } from './policy'
import type { WorkflowRun } from './store'

export type StageReceipt = {
  stageKey: string
  attempt?: number
  round?: number
  completion?: 'confirmed' | 'late'
  at: Date
  status: 'recorded' | 'withheld' | 'empty'
  output: string | null
}

export type StageOrigin = { stageKey: string; attempt: number; round: number }

export function stageOrigin(run: WorkflowRun): StageOrigin | undefined {
  const stage = run.definitionSnapshot.stages[run.stageIndex]

  return stage?.kind === 'agent_step'
    ? { stageKey: stage.key, attempt: run.attempt, round: run.round ?? 0 }
    : undefined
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
  if (outcome !== 'advance' || (next.stageIndex <= run.stageIndex && next.status !== 'completed'))
    return undefined

  return recordReceipt(run, summary, at)
}

export function recordReceipt(
  run: WorkflowRun,
  summary: string | null | undefined,
  at: Date,
  completion?: StageReceipt['completion'],
): StageReceipt[] | undefined {
  const origin = stageOrigin(run)

  if (!origin) return undefined
  const text = summary?.trim()
  const absent = summary === null ? 'withheld' : 'empty'
  const receipt: StageReceipt = {
    ...origin,
    ...(completion ? { completion } : {}),
    at,
    status: text ? 'recorded' : absent,
    output: text ? excerpt(text) : null,
  }

  return [...receiptsBefore(run, run.stageIndex), receipt]
}
