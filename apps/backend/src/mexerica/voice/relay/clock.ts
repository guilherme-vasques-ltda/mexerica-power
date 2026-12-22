/** The server's own clock, which a test may move by hand. */
export type Clock = { now: () => number; after: (ms: number, run: () => void) => () => void }

export const systemClock: Clock = {
  now: Date.now,
  after: (ms, run) => {
    const timer = setTimeout(run, ms)

    return () => clearTimeout(timer)
  },
}
