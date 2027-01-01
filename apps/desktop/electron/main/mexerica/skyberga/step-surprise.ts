// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A list of steps is written before anything happens. This stops it when the screen is not the one
// it was written for: what should show did not, or an alert, a sheet or a menu came up instead.
import { watchFor } from './step-evidence.ts'
import { sameWindow } from './window-view.ts'
import { moves, offScreen, opens } from './work-step.ts'

import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** What a step should bring up may take this long. */
const SHOWS = { watchMs: 10_000, pollMs: 250 }
/** Something else has to stay this many readings: a sheet may be drawn before its text. */
const STAYS = 4
const ANSWERS = /^(?:return|enter|space)$/

/** What was opened over the window since that reading. */
const fresh = (before: Sight, { over = [] }: Sight) =>
  over.filter((one) => !before.over?.includes(one))

/** A click, or a key that presses a button: it would answer whatever came up. */
const presses = ({ step, direct }: WorkStep) =>
  step?.action === 'click' || (direct?.action === 'keys' && ANSWERS.test(direct.keys))

/** Whether this step was not written for what came up since the step before it. */
function surprised(before: Sight, now: Sight, step: WorkStep) {
  if (!sameWindow(before.window, now.window))
    // A new document takes text and keys. What has buttons to press may be an alert.
    return before.window.appPid === now.window.appPid && presses(step)
  const came = fresh(before, now)
  const menu = came.every((one) => one.startsWith('AXMenu|'))

  // An item is picked from the menu the step before it opened.
  return came.length > 0 && !(menu && (!presses(step) || step.selector?.role === 'AXMenuItem'))
}

export function createSurprise(
  steps: readonly WorkStep[],
  shown: Sight | null,
  look: () => Promise<Sight | null>,
  signal: AbortSignal,
) {
  /** The screen the next step was written for, as far as it is known. */
  let before = shown
  /** The last step brought up what was said, which was not there before. */
  let expected = false

  return {
    /** Whether the list stops before this step, which has not run yet. */
    async stops(index: number): Promise<boolean> {
      const step = steps[index]!
      const last = steps[index - 1]

      if (offScreen(step) || opens(step)) return false
      // Only a step that may bring something up needs to know what was there.
      const next = steps[index + 1]
      const matters = moves(step) && (step.then !== undefined || (next && presses(next)))
      const came = last && moves(last) && !opens(last) && !offScreen(last) && presses(step)

      if (!came && !(matters && !before)) return false
      const now = await look()

      if (!now) return false
      const stop = !!came && !!before && !expected && surprised(before, now, step)

      before = now

      return stop
    },
    /** Waits for what this step should bring up. False when it did not come. */
    async came(index: number): Promise<boolean> {
      const { then } = steps[index]!

      expected = false
      if (then === undefined) return true
      // What was there already says nothing about this step.
      const old = before
      const known = old?.shows?.(then) === true
      let others = 0
      const seen = await watchFor(
        async () => {
          const now = await look()

          if (!now) return null
          if (now.shows?.(then) && (!known || now.content !== old?.content)) {
            before = now
            expected = !known

            return 'came' as const
          }

          // Something else came up over the window: waiting longer would not bring this.
          return old && fresh(old, now).length && ++others >= STAYS ? ('other' as const) : null
        },
        signal,
        SHOWS,
      )

      return seen === 'came'
    },
  }
}
