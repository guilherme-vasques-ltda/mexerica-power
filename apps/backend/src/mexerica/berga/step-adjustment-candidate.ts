import { config } from '@/config'

import { BERGA_STEP_KEY_PREFIX, isBergaStep } from './step-key'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'

/** Only a finished outcome can keep its original report when the conversation receives a later turn. */
export function adjustmentCandidate(
  doc: BergaRequestDoc,
  step: StoredStep | undefined,
): step is StoredStep {
  return (
    config.mexericaBergaOutcomes &&
    doc.originChannelId === undefined &&
    (doc.status === 'done' || doc.status === 'failed' || doc.status === 'stopped') &&
    step?.prepared === true &&
    step.status === 'done' &&
    step.outcome?.kind === 'done' &&
    !step.heldReport &&
    Boolean(isBergaStep(step.key)) &&
    step.key.startsWith(`${BERGA_STEP_KEY_PREFIX}${doc._id.slice(0, 16)}:`) &&
    step.key.endsWith(`:${String(step.index)}`)
  )
}
