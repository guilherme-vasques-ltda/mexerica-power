// Workflows (MEP-1627): the closed list of repair actions and what a run keeps about each one. Pure.
export const REPAIR_ACTIONS = ['automation_resume'] as const
export type RepairActionCode = (typeof REPAIR_ACTIONS)[number]

/**
 * - `awaiting`: shown to its owner, nothing changed. `refused`: the owner said no.
 * - `executing`: approved and being applied. `uncertain`: cut off, nobody knows if it applied.
 * - `watching`: applied, waiting for proof. `confirmed` / `unconfirmed`: with and without it.
 * - `broken`: applied and proved not to help. `failed`: did not apply. `unavailable`: no longer needed.
 * - `undoing`, `undone`, `undo_failed`, and `undo_blocked` when someone else changed the target.
 */
export type RepairPhase =
  | 'awaiting'
  | 'refused'
  | 'executing'
  | 'uncertain'
  | 'watching'
  | 'confirmed'
  | 'unconfirmed'
  | 'broken'
  | 'failed'
  | 'unavailable'
  | 'undoing'
  | 'undone'
  | 'undo_blocked'
  | 'undo_failed'

/** What the owner sees before approving. The approval is good for this `version` only. */
export type RepairPreview = {
  version: number
  name: string
  failures: number
  stoppedAt: Date | null
  lastGoodRunAt: Date | null
  /** Why it stopped, kept because turning it on erases it. For the Bot and the record. */
  reason: string | null
}

export type RepairStep = {
  stageKey: string
  action: RepairActionCode
  phase: RepairPhase
  preview: RepairPreview | null
  /** When the change or its undo began: past the lease, whoever was doing it is taken as gone. */
  startedAt?: Date
  /** Names this one try, and is written on the target with it: only then is a change ours. */
  attempt?: string
  approvedBy?: string
  approvedAt?: Date
  /** The version the change left behind: undo refuses to touch any other. */
  leftVersion?: number
  proofAt?: Date
  undoneAt?: Date
  reason?: string
}

export type RepairTarget = { id: string; ownerUserId: string; teamId: string }

/** `steps` follows the order the actions were offered in; the last one is the current one. */
export type RepairState = {
  automationId: string
  ownerUserId: string
  steps: RepairStep[]
}

/** Every write moves the target's version by one, so the version after a change is known before it. */
export const versionAfter = (version: number): number => version + 1

export type RepairDecision = 'approve' | 'reject' | 'undo' | 'keep'

/** Steps whose change is still in place, so undo has something to take back. */
export const APPLIED_PHASES: readonly RepairPhase[] = [
  'watching',
  'confirmed',
  'unconfirmed',
  'broken',
]

/** Running, but only waiting for the world: these hold none of the running slots. */
export const SLOTLESS_PHASES: readonly RepairPhase[] = ['uncertain', 'watching']

/** Nobody knows yet what the target looks like: the run cannot be cancelled under it. */
export const BUSY_PHASES: readonly RepairPhase[] = ['executing', 'uncertain', 'undoing']

/** What the sweep looks at again. */
export const LIVE_PHASES: readonly RepairPhase[] = ['awaiting', 'watching', ...BUSY_PHASES]
