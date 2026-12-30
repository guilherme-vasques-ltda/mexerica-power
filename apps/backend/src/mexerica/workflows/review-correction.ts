import type { RunViewer } from './recovery'
import type { WorkflowRun } from './store'

/** Show a retry only with the report it actually produced. The guidance itself stays out of the response. */
export function mayReviewCorrection(
  run: WorkflowRun,
  viewer: RunViewer,
  stageKey: string,
  at: Date,
): boolean {
  if (
    run.status !== 'completed' ||
    !viewer.canDecide ||
    run.repair ||
    run.askedByOthers ||
    run.startedBy !== viewer.userId ||
    run.definitionSnapshot.createdBy !== viewer.userId ||
    run.setAside?.some((row) => row.stageKey === stageKey)
  )
    return false
  const report = run.history.findLastIndex(
    (row) =>
      row.stageKey === stageKey && row.outcome === 'advance' && row.at.getTime() === at.getTime(),
  )

  if (report < 1) return false
  const retry = run.history.slice(0, report).findLast((row) => row.stageKey === stageKey)

  return retry?.guidedRetry === true && retry.decision === 'retry' && retry.by === viewer.userId
}
