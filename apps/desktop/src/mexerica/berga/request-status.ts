import { t } from '../../i18n/index.ts'

import type { BergaRequest } from './contract.ts'
import type { BergaStep } from './step-types.ts'

export const awaitingEvidence = (step: BergaStep) =>
  step.status === 'ready' && step.reasonCode === 'missing_outcome'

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

/** An explicit pause or a question is what matters on the collapsed row. */
export function hasUsageHold(request: BergaRequest): boolean {
  return (
    request.status === 'running' &&
    (!request.pause || request.pause.state === 'running') &&
    !request.steps.some((step) => step.status === 'waiting') &&
    request.steps.some((step) => step.usageHeld)
  )
}

export function reviewerStatus(request: BergaRequest): string | undefined {
  const reviewer = request.steps.find((step) => step.reviewer)?.reviewer

  if (!reviewer) return
  if (reviewer.confirmedModel) return t('Confirmed reviewer')

  return request.status === 'running' ? t('Requested reviewer') : t('Reviewer not confirmed')
}
