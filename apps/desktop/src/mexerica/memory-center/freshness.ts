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
