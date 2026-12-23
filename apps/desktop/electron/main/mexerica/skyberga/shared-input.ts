// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The person typed or clicked in the very window Skyberga was writing in. That step was cut, and the
// next one waits until they are done. Nothing is paused, and moving the mouse never counts.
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
    /** False when the person is still there after the longest wait. */
    async over(signal: AbortSignal): Promise<boolean> {
      const deadline = now() + SHARED_WAIT_MS

      while (active() && now() < deadline && !signal.aborted)
        await pauseFor(Math.max(1, until - now()), signal)

      return !active()
    },
  }
}
