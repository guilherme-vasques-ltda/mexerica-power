// Idle warm compaction sweeper (MEP-1208): claims due Mongo-persisted intents
// and expires stale ones. Runs an immediate tick on startup to recover intents
// left pending across restarts while their prompt cache is still warm.
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { processDueIdleCompactions } from './service'

import type { IdleCompactionDeps } from './service'

export const IDLE_COMPACTION_SWEEP_MS = 15_000

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false
let sweepDeps: IdleCompactionDeps = {}

export function runIdleCompactionSweepTick(deps: IdleCompactionDeps = sweepDeps): void {
  if (sweeping) return
  sweeping = true
  processDueIdleCompactions(undefined, deps)
    .catch((error: unknown) => {
      logError('mexerica.idle_compaction.sweep_failed', error)
    })
    .finally(() => {
      sweeping = false
    })
}

export function startIdleCompactionSweeper(
  enabled = config.mexericaIdleWarmCompaction,
  deps: IdleCompactionDeps = {},
): void {
  if (timer || !enabled) return
  sweepDeps = deps
  runIdleCompactionSweepTick(deps)
  timer = setInterval(() => runIdleCompactionSweepTick(sweepDeps), IDLE_COMPACTION_SWEEP_MS)
  timer.unref()
}

export function stopIdleCompactionSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
  sweepDeps = {}
}
