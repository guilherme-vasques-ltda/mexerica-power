import type { OutsideSignal } from './outside-signals/signals.ts'

/** What the server says about a step besides its result. */
export type StepMarks = {
  /** Why the outside text this call read may carry an order for the Bot. */
  outsideSignals?: OutsideSignal[]
  /** Refused in an automatic turn, and Full Access would let it run. */
  needsFullAccess?: true
}
