// Workflows (MEP-1627): how long a repair waits for its own change, and for the proof of it. Pure.
import type { RepairOrder } from './actions'
import type { RepairStep } from './types'

/** How long a change may still land; past it, whoever was applying one is gone. */
export const LEASE_MS = 2 * 60_000
/** When a change that never landed may be asked for again: no clock is off by the rest of it. */
export const RETRY_MS = 2 * LEASE_MS
/** How long a repaired target may go without a run before the repair ends unproven. */
export const PROOF_MS = 30 * 24 * 60 * 60_000

export const waited = (step: RepairStep, now: Date): number =>
  now.getTime() - (step.startedAt?.getTime() ?? 0)

export const orderOf = (step: RepairStep, version = 0): RepairOrder => ({
  version,
  attempt: step.attempt ?? '',
  before: new Date((step.startedAt?.getTime() ?? 0) + LEASE_MS),
})
