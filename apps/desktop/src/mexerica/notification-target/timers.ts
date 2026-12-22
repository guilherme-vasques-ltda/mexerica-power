// Original clean-room implementation for Mexerica (MEP-1572).
/** The timers the opening waits with, so a test can drive them. */
export type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown
  clearTimeout: (id: unknown) => void
}

export const realTimers: Timers = {
  setTimeout: (run, ms) => window.setTimeout(run, ms),
  clearTimeout: (id) => window.clearTimeout(id as number),
}
