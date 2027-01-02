// Mexerica: closing conversations at rest to free memory, taken out of memory-protection.ts.
import { MIN_IDLE_RECLAIM_SECS, reclaimIdleRuntime } from './memory-protection-host.ts'

import type { MemoryProtectionDeps } from './memory-protection.ts'

export const IDLE_RECLAIM_PERCENT = 80
export const EMERGENCY_RECLAIM_PERCENT = 90
export const RECHECK_WAIT_MS = 250
const MIN_MEASURABLE_DROP_PERCENT = 0.5
const MAX_IDLE_RECLAIM_PASSES = 50

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
export const above = (percent: number | null, threshold: number): percent is number =>
  percent !== null && percent > threshold

export async function reclaimIdleAcrossRuntimes(
  deps: MemoryProtectionDeps,
  initialPercent: number,
  /** Every conversation at rest, even one that just ended, however little each one frees. */
  all = false,
) {
  const downTo = all ? EMERGENCY_RECLAIM_PERCENT : IDLE_RECLAIM_PERCENT
  const minIdleSecs = all ? 0 : MIN_IDLE_RECLAIM_SECS
  const reclaimIdle = deps.reclaimIdle ?? reclaimIdleRuntime
  const waitMs = deps.waitMs ?? sleep
  let percent: number | null = initialPercent
  let reclaimed = 0

  for (let pass = 0; pass < MAX_IDLE_RECLAIM_PASSES; pass++) {
    if (!above(percent, downTo)) break
    const passBefore = percent
    let reclaimedThisPass = false

    for (const runtime of deps.runtimes()) {
      if (!above(percent, downTo)) return { percent, reclaimed }
      if (!(await reclaimIdle(runtime, minIdleSecs).catch(() => false))) continue
      reclaimed++
      reclaimedThisPass = true
      await waitMs(RECHECK_WAIT_MS)
      percent = await deps.readMemoryPercent()
    }
    const dropped = percent !== null && passBefore - percent >= MIN_MEASURABLE_DROP_PERCENT

    if (!reclaimedThisPass || !(dropped || all)) break
  }

  return { percent, reclaimed }
}
