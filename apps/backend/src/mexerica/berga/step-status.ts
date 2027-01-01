// Where a delegated step stands, apart from the store so what the store imports can ask it too.
import { config } from '@/config'

import type { BergaStepStatus, StoredStep } from './dispatch-store'

export const RUN_CRASHED = 'run_crashed'
export const MISSING_OUTCOME = 'missing_outcome'

const TERMINAL: ReadonlySet<BergaStepStatus> = new Set([
  'ready',
  'done',
  'blocked',
  'failed',
  'stopped',
  'skipped',
])

export const isTerminal = (status: BergaStepStatus) => TERMINAL.has(status)
export const isCrashed = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  step.status === 'failed' && step.reasonCode === RUN_CRASHED

/** A plain "ready" is intentional. Only "done" without evidence awaits another report. */
export const isAwaitingOutcome = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  config.mexericaBergaOutcomes && step.status === 'ready' && step.reasonCode === MISSING_OUTCOME

/** A closing state may still wait for a resumed run or valid completion evidence. */
export const isSettled = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  isTerminal(step.status) && !isCrashed(step) && !isAwaitingOutcome(step)
