import { bool } from './env'

/** Where a running turn stops for good and waits for a person (MEP-1574). The warnings stay at 3 and 6. */
export const TURN_PAUSE_LIMITS = {
  /** The same tool call, with the same arguments, this many times. */
  repeat: 12,
  /** The same short sequence of steps (2 to 4 steps) this many times in a row. */
  cycle: 6,
  /** Tool steps in a row that ended in an error. */
  error: 8,
} as const

/** A pause nobody answers lets go of its queue after this long. */
export const TURN_PAUSE_TTL_MS = 24 * 60 * 60_000
/** A settled pause is kept this long, only to answer a late click with what happened. */
export const TURN_PAUSE_KEEP_MS = 30 * 24 * 60 * 60_000

export type TurnPauseLimits = { repeat: number; cycle: number; error: number }

export function mexericaTurnPauseConfig() {
  return {
    /** On unless set false; off, a turn that repeats itself only warns. It also needs Redis (active.ts). */
    enabled: bool('MEXERICA_TURN_PAUSE', true),
    limits: TURN_PAUSE_LIMITS as TurnPauseLimits,
    ttlMs: TURN_PAUSE_TTL_MS,
  }
}
