// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A control that is not on a screen that stands still is not on its way: waiting longer only costs.
import { pauseFor } from './step-evidence.ts'

import type { Sight } from './window-view.ts'

/** How long a screen that does not change is given to show a control, or to let go of it. */
const STILL_MS = 1500

/** Waits for a control to show. False once the screen without it has settled, or after `until`. */
export function untilStill(signal: AbortSignal) {
  let still: { content: string; since: number } | null = null
  const settled = async (look: () => Promise<Sight | null>) => {
    const content = (await look())?.content

    if (!content) still = null
    else if (still?.content !== content) still = { content, since: performance.now() }

    return !!still && performance.now() - still.since >= STILL_MS
  }

  return async (
    /** `over`: nobody waits for it any more. */
    appears: (over: AbortSignal) => Promise<boolean>,
    look: () => Promise<Sight | null>,
    until: number,
  ) => {
    const over = new AbortController()
    const shows = appears(over.signal)

    try {
      for (;;) {
        if (await settled(look)) return false
        const shown = await Promise.race([shows, pauseFor(250, signal).then(() => null)])

        if (shown !== null) return shown
        if (signal.aborted || performance.now() >= until) return false
      }
    } finally {
      over.abort()
    }
  }
}
