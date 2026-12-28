const set = globalThis.setTimeout

/** Import it in a test of a race with a long fallback timer: what loses the race no longer keeps the finished test's process open. */
globalThis.setTimeout = ((run: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
  const timer = set(run, ms, ...args)

  return (ms ?? 0) >= 1000 ? timer.unref() : timer
}) as typeof setTimeout
