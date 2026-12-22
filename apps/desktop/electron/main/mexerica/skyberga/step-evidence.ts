// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a step changed in the window it acted on. The executor only watches the control it used,
// for an instant; most buttons change something else, or change it later. Read-only.
import { createHash } from 'node:crypto'

import type { AxSnapshot } from './ax-resolver.ts'

export const STEP_WATCH_MS = 1500
const STEP_POLL_MS = 100

/** Digits are folded, so a clock or a counter that ticks on its own is never taken for proof. */
const still = (text: string | undefined) => (text ?? '').replace(/\p{Nd}+/gu, '#')

/** One fingerprint of the window's controls. No label leaves this function. */
export function windowTrace(
  snapshot: Pick<AxSnapshot, 'nodes' | 'windowTitle' | 'windowFrame'>,
): string {
  const { x, y } = snapshot.windowFrame
  const hash = createHash('sha256').update(still(snapshot.windowTitle))

  for (const { role, depth, enabled, frame, label, title, description } of snapshot.nodes)
    hash.update(
      JSON.stringify([
        role,
        depth,
        enabled,
        frame && [frame.x - x, frame.y - y, frame.width, frame.height].map(Math.round),
        [label, title, description].map(still),
      ]),
    )

  return hash.digest('hex')
}

export const pauseFor = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)

    signal.addEventListener('abort', done, { once: true })
    if (signal.aborted) done()
  })

/** Asks again until something is seen or the time is up. Null means it was never seen. */
export async function watchFor<T>(
  look: () => Promise<T | null> | T | null,
  signal: AbortSignal,
  { watchMs = STEP_WATCH_MS, pollMs = STEP_POLL_MS } = {},
): Promise<T | null> {
  const end = performance.now() + watchMs

  while (!signal.aborted) {
    const seen = await look()

    if (signal.aborted) return null
    if (seen !== null) return seen
    if (performance.now() >= end) return null
    await pauseFor(pollMs, signal)
  }

  return null
}
