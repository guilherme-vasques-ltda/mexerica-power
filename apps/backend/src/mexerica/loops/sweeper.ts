// Loops (MEP-994): follows the checks Bots scheduled on themselves. A plain interval like the
// reminders' own sweep, so it runs without Redis; every step is idempotent across replicas.
import { mexericaLoopsEnabled } from '@/config/mexerica-loops'
import { logError } from '@/lib/observability'

import { advanceLoops, countLoopTokens } from './advance'

export const LOOP_SWEEP_MS = 60_000

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false

export async function sweepLoops(now = new Date()): Promise<void> {
  await advanceLoops(now)
  await countLoopTokens(now)
}

/** Starts the sweep unless Loops are switched off: then every loop waits where it is. */
export function startLoopSweeper(enabled = mexericaLoopsEnabled()): void {
  if (timer || !enabled) return
  const sweep = () => {
    if (sweeping) return
    sweeping = true
    sweepLoops()
      .catch((error: unknown) => {
        logError('mexerica.loop.sweep_failed', error)
      })
      .finally(() => {
        sweeping = false
      })
  }

  timer = setInterval(sweep, LOOP_SWEEP_MS)
  timer.unref()
}

export function stopLoopSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
