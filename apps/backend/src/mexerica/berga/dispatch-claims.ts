import { stepField } from './dispatch-deps'
import {
  activeDispatch,
  bergaRequests,
  isAwaitingOutcome,
  isTerminal,
  LIMITS,
  MISSING_OUTCOME,
} from './dispatch-store'

import type { BergaRequestDoc, BergaStepStatus, StoredStep } from './dispatch-store'

/** Moves one step on only from the state it was read in, so racing workers change it once. */
export async function setStep(
  doc: BergaRequestDoc,
  step: StoredStep,
  from: BergaStepStatus[],
  change: Partial<StoredStep>,
) {
  const at = new Date()
  const set = Object.fromEntries(
    Object.entries({
      ...change,
      ...(change.status && isTerminal(change.status) ? { finishedAt: at } : {}),
    }).map(([field, value]) => [stepField(step.index, field), value]),
  )
  const closesReview = Boolean(
    change.status && change.status !== 'ready' && isAwaitingOutcome(step),
  )
  const reason = stepField(step.index, 'reasonCode')
  const result = await bergaRequests().updateOne(
    {
      _id: doc._id,
      status: 'running',
      ...(change.reasonCode === 'stalled_after_retry' ? activeDispatch(doc) : {}),
      ...(from.includes('starting') && step.startingAt
        ? { [stepField(step.index, 'startingAt')]: step.startingAt }
        : {}),
      [stepField(step.index, 'status')]: { $in: from },
      ...(closesReview ? { [reason]: MISSING_OUTCOME } : {}),
    },
    {
      $set: { ...set, updatedAt: at },
      ...(closesReview && change.reasonCode === undefined ? { $unset: { [reason]: '' } } : {}),
    },
  )

  return result.matchedCount > 0
}

/** Whether a stop, of the request or of this step alone, landed since the step was read. */
export const wasStopped = (
  now: Pick<BergaRequestDoc, 'status' | 'steps'> | null,
  step: StoredStep,
) => now?.status === 'stopped' || now?.steps[step.index]?.status === 'stopped'

/** Takes a pending step, or one whose start was interrupted, for this worker alone. */
export async function claimStep(doc: BergaRequestDoc, step: StoredStep) {
  const status = stepField(step.index, 'status')
  const startingAt = stepField(step.index, 'startingAt')
  const claimable =
    step.status === 'starting'
      ? { [status]: 'starting', [startingAt]: { $lt: new Date(Date.now() - LIMITS.startLeaseMs) } }
      : { [status]: 'pending' }
  const at = new Date()
  const claimed = await bergaRequests().updateOne(
    {
      ...activeDispatch(doc),
      ...claimable,
      ...(step.method
        ? { [stepField(step.index, 'methodResumeAt')]: step.methodResumeAt ?? { $exists: false } }
        : {}),
      ...(step.status === 'starting' && !step.prepared
        ? { [stepField(step.index, 'prepared')]: { $ne: true } }
        : {}),
    },
    { $set: { [status]: 'starting', [startingAt]: at, updatedAt: at } },
  )

  return claimed.modifiedCount ? at : null
}
