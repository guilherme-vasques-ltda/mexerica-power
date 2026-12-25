type Timer = { at: number; every?: number; run: () => void }

/**
 * Timers that move only when a test says so, without `jest`, which the module-registry guard keeps
 * out of the suite. Call `stop` in a `finally`, or every later test inherits this clock.
 */
export function simulatedClock() {
  const real = { setTimeout, setInterval, clearTimeout, clearInterval }
  const timers = new Map<number, Timer>()
  let now = 0
  let next = 1
  const add = (run: () => void, ms = 0, repeats = false) => {
    timers.set(next, { at: now + ms, every: repeats ? ms : undefined, run })

    return next++
  }
  const clear = (id: unknown) => {
    timers.delete(id as number)
  }

  Object.assign(globalThis, {
    setTimeout: (run: () => void, ms?: number) => add(run, ms),
    setInterval: (run: () => void, ms?: number) => add(run, ms, true),
    clearTimeout: clear,
    clearInterval: clear,
  })

  return {
    /** Lets `ms` go by, answering what each timer started before the next one runs. */
    async pass(ms: number) {
      const until = now + ms

      for (;;) {
        for (let turn = 0; turn < 10; turn++) await Promise.resolve()
        const [due] = [...timers]
          .filter(([, { at }]) => at <= until)
          .sort(([, a], [, b]) => a.at - b.at)

        if (!due) break
        const [id, timer] = due

        now = timer.at
        if (timer.every === undefined) timers.delete(id)
        else timer.at += timer.every
        timer.run()
      }
      now = until
    },
    stop() {
      Object.assign(globalThis, real)
    },
  }
}
