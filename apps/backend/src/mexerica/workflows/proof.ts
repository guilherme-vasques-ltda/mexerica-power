// The review uses the nearest Agent step in the run's original order.
import type { StageOrigin, StageReceipt } from './receipts'
import type { WorkflowRun } from './store'

function isCurrentReceipt(run: WorkflowRun, row: StageReceipt) {
  if (run.definitionSnapshot.stages[run.stageIndex]?.key !== row.stageKey)
    return row.completion !== 'late'
  if (row.attempt !== undefined && (row.attempt !== run.attempt || row.round !== (run.round ?? 0)))
    return false

  return row.completion === 'late'
    ? run.status === 'cancelled' && run.cancelledStage?.settled === 'finished'
    : run.status === 'completed'
}

/** The original step for each receipt, with skipped and superseded work left out. */
export function visibleReceipts(run: WorkflowRun) {
  const finished = new Set(
    run.definitionSnapshot.stages
      .slice(0, run.stageIndex + 1)
      .filter((stage) => stage.kind === 'agent_step')
      .map((stage) => stage.key),
  )

  for (const row of run.setAside ?? []) {
    if (row.choice === 'skip') finished.delete(row.stageKey)
  }

  return (run.receipts ?? []).filter(
    (row) => finished.has(row.stageKey) && isCurrentReceipt(run, row),
  )
}

function sameOrigin(origin: StageOrigin | undefined, receipt: StageReceipt) {
  return (
    origin?.stageKey === receipt.stageKey &&
    origin.attempt === receipt.attempt &&
    origin.round === receipt.round
  )
}

export function presentProof(run: WorkflowRun, rows: readonly StageReceipt[]) {
  const empty = { proof: null, lastOutput: null, lastVerdict: null, verdictOrigin: null }
  const stage = run.definitionSnapshot.stages
    .slice(0, run.stageIndex + 1)
    .findLast((step) => step.kind === 'agent_step')

  if (!stage) return empty
  const stageKey = stage.key
  const receipt = rows.find((row) => row.stageKey === stageKey)
  const skipped = run.setAside?.some((row) => row.stageKey === stageKey && row.choice === 'skip')

  if (skipped) return { ...empty, proof: { stageKey, status: 'skipped' as const } }
  if (receipt?.attempt === undefined || receipt.round === undefined) {
    const legacy =
      receipt ||
      (run.receipts === undefined &&
        ((run.lastOutput && (!run.lastOutputStage || run.lastOutputStage === stageKey)) ||
          (run.lastVerdict && !run.lastVerdictOrigin)))

    return {
      ...empty,
      proof: { stageKey, status: legacy ? ('unverified' as const) : ('missing' as const) },
    }
  }

  const { attempt, round, completion, status } = receipt
  const { lastOutput, lastOutputStage, lastOutputOrigin, lastVerdict, lastVerdictOrigin } = run
  const output =
    status === 'recorded' && lastOutputStage === stageKey && sameOrigin(lastOutputOrigin, receipt)
      ? (lastOutput ?? receipt.output)
      : receipt.output
  const verifiedVerdict =
    status === 'recorded' &&
    completion !== 'confirmed' &&
    sameOrigin(lastVerdictOrigin, receipt) &&
    lastVerdict?.recordedAt === receipt.at.toISOString()
      ? lastVerdict
      : null

  return {
    proof: { stageKey, attempt, round, status, ...(completion ? { completion } : {}) },
    lastOutput: output ?? '',
    // The earlier snapshot and its diff may belong to a different step or attempt.
    lastVerdict: verifiedVerdict && {
      recordedAt: verifiedVerdict.recordedAt,
      parse: verifiedVerdict.parse,
      outcome: verifiedVerdict.outcome,
      items: verifiedVerdict.items,
      changes: [],
    },
    verdictOrigin: verifiedVerdict ? lastVerdictOrigin : null,
  }
}
