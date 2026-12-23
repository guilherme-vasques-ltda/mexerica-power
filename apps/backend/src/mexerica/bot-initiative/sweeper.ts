// Lets each Bot whose person allowed it look at its own work now and then (MEP-1769). Every look is
// claimed in the database, so any number of servers run this and each Bot is looked at once.
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'

import { liveLook, look } from './look'
import { claimDue, release } from './store'

import type { LookDeps } from './look'

export const SWEEP_MS = 60_000
export const MAX_PER_SWEEP = 10

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false

export async function sweepInitiatives(deps: LookDeps = liveLook): Promise<number> {
  let looked = 0

  while (looked < MAX_PER_SWEEP && !isShuttingDown()) {
    const row = await claimDue(deps.now())

    if (!row) break
    looked += 1
    try {
      await look(row, deps)
    } catch (error) {
      logError('mexerica.bot_initiative.look_failed', error, { session_id: row.botId })
      await release(row, deps.now())
    }
  }

  return looked
}

export function startInitiativeSweeper(): void {
  if (timer) return
  timer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    sweepInitiatives()
      .catch((error: unknown) => {
        logError('mexerica.bot_initiative.sweep_failed', error)
      })
      .finally(() => {
        sweeping = false
      })
  }, SWEEP_MS)
  timer.unref()
}

export function stopInitiativeSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
