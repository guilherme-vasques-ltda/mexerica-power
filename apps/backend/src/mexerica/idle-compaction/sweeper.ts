// Idle warm compaction sweeper (MEP-1208): claims due Mongo-persisted intents
// and expires stale ones. Runs an immediate tick on startup to recover intents
// left pending across restarts while their prompt cache is still warm.
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { processDueIdleCompactions } from './service'

export const IDLE_COMPACTION_SWEEP_MS = 15_000

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false

export function runIdleCompactionSweepTick(): void {
  if (sweeping) return
  sweeping = true
  processDueIdleCompactions()
    .catch((error: unknown) => {
      logError('mexerica.idle_compaction.sweep_failed', error)
    })
    .finally(() => {
      sweeping = false
    })
}

export function startIdleCompactionSweeper(enabled = config.mexericaIdleWarmCompaction): void {
  if (timer || !enabled) return
  runIdleCompactionSweepTick()
  timer = setInterval(runIdleCompactionSweepTick, IDLE_COMPACTION_SWEEP_MS)
  timer.unref()
}

export function stopIdleCompactionSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
