// What a step carries besides its result, live and in the transcript, for the app to say something about it.
import { outsideSignalsField } from '@/mexerica/outside-signals/detect'

import type { OutsideSignalsField } from '@/mexerica/outside-signals/detect'

export type StepMarks = OutsideSignalsField & {
  /** Refused in an automatic turn, and Full Access would let it run. */
  needsFullAccess?: true
}

/** The marks of a stored or received step: each absent when there is nothing to say. */
export function stepMarks(step: {
  outsideSignals?: unknown
  needsFullAccess?: unknown
}): StepMarks {
  return {
    ...outsideSignalsField(step.outsideSignals),
    ...(step.needsFullAccess === true ? { needsFullAccess: true } : {}),
  }
}
