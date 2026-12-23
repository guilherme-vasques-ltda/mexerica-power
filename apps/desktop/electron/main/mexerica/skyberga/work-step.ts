// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One step of a longer job, as the Bot writes it: the same fields as a Live `act`, plus whether
// it sends or deletes for good.
import { readCall } from '../../skyberga/live/live-tools-schema.ts'

import { careOf } from './careful-labels.ts'

import type { EndingKind } from './hold.ts'
import type { LiveDirectStep } from './live-actions.ts'
import type { LiveStep } from '../../skyberga/live/live-tools-schema.ts'

export const MAX_WORK_STEPS = 20

type Selector = { role: string; redactedLabel: string }
export type WorkStep = (
  | { direct: LiveDirectStep; selector: null; step: null }
  | { direct: null; selector: Selector; step: LiveStep }
) & {
  /** It cannot be taken back, so the three seconds come first. */
  ends: EndingKind | null
  /** Scrolls on until the person pauses it or the page ends. */
  keepsGoing: boolean
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

/** The button's own name counts too, so a step the Bot forgot to mark still waits. */
function endingOf(step: LiveStep | null, label: string, said: unknown): EndingKind | null {
  if (said === 'send' || said === 'delete') return said
  if (step?.action !== 'click') return null
  const care = careOf(label.normalize('NFKC').toLowerCase())

  if (care.denies || care.undoes) return null
  if (care.deletes) return 'delete'

  return care.sends ? 'send' : null
}

function readStep(value: unknown): WorkStep | null {
  if (!record(value)) return null
  const { ends, until_stopped: until, ...input } = value
  const call = readCall('act', input)

  if (
    !call ||
    (ends !== undefined && ends !== 'send' && ends !== 'delete') ||
    (until !== undefined && typeof until !== 'boolean')
  )
    return null
  const { direct, step, selector } = call
  const keepsGoing = until === true

  if (keepsGoing && direct?.action !== 'window_scroll') return null
  if (direct)
    return { direct, selector: null, step: null, ends: endingOf(null, '', ends), keepsGoing }

  return step
    ? {
        direct: null,
        selector,
        step,
        ends: endingOf(step, selector.redactedLabel, ends),
        keepsGoing,
      }
    : null
}

/** Null when any step is malformed: nothing runs from a list only half understood. */
export function readWorkSteps(value: unknown): WorkStep[] | null {
  if (!Array.isArray(value) || value.length > MAX_WORK_STEPS) return null
  const steps = value.map(readStep)

  return steps.every((step) => step !== null) ? steps : null
}
