import type { Governance } from './contract'

/** Past the usual period and still in use. Expired and incorrect memories have their own state. */
export function needsCheck(governance?: Governance) {
  return Boolean(
    governance?.stale &&
    governance.staleAfterDays &&
    !governance.expired &&
    governance.feedback !== 'wrong',
  )
}

/** Full, three quarters, half or empty: enough to compare at a glance without a score. */
export function strengthLevel(ratio: number | null) {
  if (ratio === null || ratio > 0.75) return 4
  if (ratio > 0.5) return 3

  return ratio > 0 ? 2 : 0
}

/** Closest to a check first; what never asks for one goes last. */
export function validityOrder(governance?: Governance) {
  if (needsCheck(governance)) return 0

  return governance?.freshnessRatio ?? 2
}
