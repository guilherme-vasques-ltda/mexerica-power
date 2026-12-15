// When a one-time code is computed (MEP-804): only after approval, never with less than five
// seconds left in its step. Then it waits for the next step once, within the deadline, and checks
// the page again. The wall clock and a monotonic one are compared across the wait: a change of
// the system time or a sleep cancels it. Neighbouring steps are never tried.
import { counterAt, totpCode } from '../../vault/totp.ts'

import type { TotpKey } from '../../vault/totp.ts'

export const MIN_LEFT_MS = 5_000
export const MAX_DRIFT_MS = 2_000
/** Past the step's edge, so the wall clock is surely in the next step. */
const EDGE_MS = 50

export type Clocks = {
  wall: () => number
  mono: () => number
  wait: (ms: number) => Promise<void>
}

export type Timed =
  | { ok: true; code: string; counter: bigint }
  | { ok: false; status: 'expired' | 'unavailable' | 'denied' }

const leftIn = (wall: number, period: number) => period * 1000 - (wall % (period * 1000))

/** The code for now, or why not; `secret.key` is zeroed before it returns. */
export async function codeAtSafeMoment(
  secret: TotpKey,
  clocks: Clocks,
  options: { deadlineMono: number; verify: () => boolean | Promise<boolean> },
): Promise<Timed> {
  try {
    const wall0 = clocks.wall()
    const mono0 = clocks.mono()
    let wall = wall0
    const left = leftIn(wall0, secret.period)

    if (left < MIN_LEFT_MS) {
      if (mono0 + left + EDGE_MS > options.deadlineMono) return { ok: false, status: 'expired' }
      await clocks.wait(left + EDGE_MS)
      wall = clocks.wall()
      if (Math.abs(wall - wall0 - (clocks.mono() - mono0)) > MAX_DRIFT_MS)
        return { ok: false, status: 'unavailable' }
      if (!(await options.verify())) return { ok: false, status: 'denied' }
      if (leftIn(wall, secret.period) < MIN_LEFT_MS) return { ok: false, status: 'expired' }
    }

    return { ok: true, code: totpCode(secret, wall), counter: counterAt(wall, secret.period) }
  } finally {
    secret.key.fill(0)
  }
}

/** The live clocks: Date for the wall, the process's monotonic clock for the other. */
export const liveClocks: Clocks = {
  wall: () => Date.now(),
  mono: () => Number(process.hrtime.bigint() / 1_000_000n),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}
