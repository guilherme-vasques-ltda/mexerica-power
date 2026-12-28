type Timer = { at: number; order: number; every?: number; run: () => void }

/** Turns of the event loop with nothing to run that count as idle: the code under test yields a few itself. */
const QUIET_TURNS = 10
/** How much time may jump before a real moment passes, for a file or a module still being read. */
const BREATH_EVERY_MS = 50
/** A jump this far may be a page's next refresh, not a wait of the test: it needs that many real moments of quiet. */
const FAR_MS = 1000
const FAR_BREATHS = 5

/**
 * For tests of code that waits but has no outside work to wait for: whenever nothing is left to
 * run, time jumps to the next timer. Waits keep their real lengths and order, whatever the load
 * on the computer, and cost none of its time.
 */
export function jumpClock(moveDate: (ms: number) => void = movingDate()): void {
  const pause = globalThis.setTimeout
  const began = Math.trunc(performance.now())
  const timers = new Map<object, Timer>()
  let passed = 0
  let breathe = BREATH_EVERY_MS
  let calm = 0
  let order = 0
  let turning = false

  const turn = (quiet: number) => {
    if (timers.size === 0) {
      turning = false

      return
    }
    if (quiet > 0) {
      setImmediate(turn, quiet - 1)

      return
    }
    const [[handle, next]] = [...timers].sort(([, a], [, b]) => a.at - b.at || a.order - b.order)

    if (passed >= breathe || (next.at - passed >= FAR_MS && calm < FAR_BREATHS)) {
      calm++
      breathe = passed + BREATH_EVERY_MS
      pause(turn, 1, QUIET_TURNS)

      return
    }
    calm = 0

    if (next.at > passed) {
      moveDate(next.at - passed)
      passed = next.at
    }
    if (next.every === undefined) timers.delete(handle)
    else Object.assign(next, { at: next.at + next.every, order: order++ })
    setImmediate(turn, QUIET_TURNS)
    next.run()
  }
  const add = (run: () => void, wait: number, repeats = false) => {
    const ms = Math.max(1, Math.trunc(wait) || 0)
    const handle = { ref: () => handle, unref: () => handle, hasRef: () => true }

    calm = 0
    timers.set(handle, { at: passed + ms, order: order++, every: repeats ? ms : undefined, run })
    if (!turning) {
      turning = true
      setImmediate(turn, QUIET_TURNS)
    }

    return handle
  }
  const clear = (handle: object) => timers.delete(handle)

  globalThis.setTimeout = ((run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) =>
    add(() => run(...args), ms)) as unknown as typeof setTimeout
  globalThis.setInterval = ((run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) =>
    add(() => run(...args), ms, true)) as unknown as typeof setInterval
  globalThis.clearTimeout = clear as unknown as typeof clearTimeout
  globalThis.clearInterval = clear as unknown as typeof clearInterval
  performance.now = () => began + passed
}

/** A `Date` that stands still until it is moved. */
function movingDate(): (ms: number) => void {
  const RealDate = globalThis.Date
  let now = Date.now()

  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      super(...((args.length > 0 ? args : [now]) as [number]))
    }

    static override readonly now = () => now
  } as DateConstructor

  return (ms) => {
    now += ms
  }
}
