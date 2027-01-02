// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The person typed or clicked in the very window Skyberga was writing in. That step was cut, and the
// next one waits until they are done and is planned again. Nothing is paused, and moving the mouse never counts.
import { pauseFor } from './step-evidence.ts'

/** Without a key or a click for this long, the window is free again. */
export const QUIET_MS = 1000
/** A step does not wait longer than this for the person to finish. */
export const SHARED_WAIT_MS = 10_000

export function createSharedInput(now: () => number) {
  let until = -Infinity
  const active = () => now() < until

  return {
    touch() {
      until = now() + QUIET_MS
    },
    active,
    /**
     * True when there was someone to wait for. What was planned before that is out of date, whether
     * they are done or still there: the caller ends its step and the next one looks again.
     */
    async waited(signal: AbortSignal): Promise<boolean> {
      if (!active()) return false
      const deadline = now() + SHARED_WAIT_MS

      while (active() && now() < deadline && !signal.aborted)
        await pauseFor(Math.max(1, until - now()), signal)

      return true
    },
  }
}
