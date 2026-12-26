// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Keep scrolling until I say stop": one small scroll after another in the same window, each through
// the same checks as any other step. A pause waits here; "stop" ends it with nothing left paused.
import { sameSurface } from './safety-gate.ts'
import { pauseFor } from './step-evidence.ts'

import type { LiveDirectStep, StillThere } from './live-actions.ts'
import type { Surface } from './safety-gate.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { SkybergaWork } from './work.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** From slow to fast: lines in each scroll, and the rest after it. */
const PACES = [
  { amount: 1, rest: 900 },
  { amount: 2, rest: 500 },
  { amount: 3, rest: 350 },
  { amount: 6, rest: 200 },
  { amount: 10, rest: 100 },
] as const
const START_PACE = 2
const MAX_MS = 10 * 60_000
/** A page still loading may not move once. Twice in a row, it is the end. */
const STILL_AT_END = 2
/** A slow Mac may miss the moment of one scroll, and nothing is sent then. This many in a row end it. */
const MISSES = 3

type Deps = {
  work: Pick<SkybergaWork, 'checkpoint' | 'activity' | 'step'>
  controller: Pick<SkybergaSessionController, 'signalFor'>
  direct: (
    step: LiveDirectStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    there: StillThere,
  ) => Promise<ToolOutcome>
  /** What the bar says meanwhile. */
  line: () => string
  maxMs?: number
}
type Run = { pace: number; line: string; abort: AbortController; finished: Promise<void> }

export function createKeepScrolling(deps: Deps) {
  let run: Run | null = null

  /** Someone else's step took the bar: two hands never act at once. */
  const mine = (current: Run) => run === current && deps.work.activity().step === current.line

  async function scroll(
    current: Run,
    direction: 'up' | 'down',
    window: Surface,
    first: SkybergaGrant,
    started: (outcome: ToolOutcome | null) => void,
  ) {
    const { signal } = current.abort
    const until = performance.now() + (deps.maxMs ?? MAX_MS)
    let grant = first
    let still = 0
    let missed = 0
    let left = false

    while (performance.now() < until && still < STILL_AT_END) {
      const go = await deps.work.checkpoint(grant, signal)

      if (!go || !mine(current)) return
      grant = go.grant
      const live = deps.controller.signalFor(grant)

      if (!live) return
      const { amount, rest } = PACES[current.pace]!
      // Stopping is read right before the scroll: cutting the reading short would pause the session.
      const outcome = await deps.direct(
        { action: 'window_scroll', direction, amount },
        grant,
        live,
        async (surface) => {
          left ||= !sameSurface(surface, window)

          return !signal.aborted && mine(current) && !left
        },
      )

      const failure = signal.aborted || outcome.ok ? null : outcome.reason

      if (failure === 'target_changed' && !left && !live.aborted && ++missed < MISSES) {
        await pauseFor(rest, signal)
        continue
      }
      started(signal.aborted || failure === 'person_busy' ? null : outcome)
      missed = 0
      if (outcome.ok) still = 0
      else if (outcome.reason === 'unconfirmed') still++
      // A pause cut it, or the person was using the window: the checkpoint says when to go on.
      else if (!live.aborted && outcome.reason !== 'person_busy') return
      await pauseFor(rest, signal)
    }
  }

  function end(): boolean {
    if (!run) return false
    const current = run
    const shown = mine(current)

    run = null
    current.abort.abort()
    if (shown) deps.work.step(null)

    return shown
  }

  return {
    /** Settles after the first scroll. Null when it was stopped, or gave way, before that. */
    async start(
      direction: 'up' | 'down',
      window: Surface,
      grant: SkybergaGrant,
    ): Promise<ToolOutcome | null> {
      const previous = run?.finished

      end()
      await previous
      if (run) return null
      const current: Run = {
        pace: START_PACE,
        line: deps.line(),
        abort: new AbortController(),
        finished: Promise.resolve(),
      }

      run = current
      deps.work.step(current.line, { hold: true })

      return new Promise((resolve) => {
        current.finished = scroll(current, direction, window, grant, resolve)
          .catch(() => {})
          .then(() => {
            resolve(null)
            if (run === current) end()
          })
      })
    },
    /** False when it was not scrolling. */
    stop: end,
    pace(change: 1 | -1): boolean {
      if (!run || !mine(run)) return false
      run.pace = Math.min(PACES.length - 1, Math.max(0, run.pace + change))

      return true
    },
  }
}
