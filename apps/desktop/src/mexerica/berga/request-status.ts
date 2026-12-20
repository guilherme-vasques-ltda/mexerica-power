import type { BergaRequest } from './contract.ts'

const PAUSED_STEP_STATUSES = new Set(['blocked', 'ready', 'incomplete', 'handoff_needed'])

/** Steps stopped by an outcome (or awaiting review) instead of finished. */
export function pausedStepCount(request: BergaRequest): number {
  return request.steps.filter((step) =>
    step.outcome ? step.outcome.kind !== 'done' : PAUSED_STEP_STATUSES.has(step.status),
  ).length
}

/** A request the server closed as failed only because its steps wait on the person, not because a step failed. */
export function requestNeedsYou(request: BergaRequest): boolean {
  if (request.status !== 'failed') return false
  if (request.steps.some((step) => step.status === 'failed' || step.status === 'stopped'))
    return false

  return pausedStepCount(request) > 0
}
