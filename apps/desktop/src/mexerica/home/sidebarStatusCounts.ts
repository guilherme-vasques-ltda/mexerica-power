import type { RowDot } from '../../lib/subAgentState.ts'

export type SidebarStatusCounts = {
  waiting: number
  failed: number
}

/** A row or sub-task that can be waiting on the person or failed. */
export type SidebarStatusSource = {
  dot?: RowDot
  failed?: boolean
}

/** The compact number of a count: nothing at zero, digits up to 9, then 9+. */
export function formatStatusCount(count: number): string {
  if (count <= 0) return ''
  if (count > 9) return '9+'

  return String(count)
}

/** How many rows of a Bot, group or sub-task list wait on the person and how many failed. */
export function countSidebarStatuses(rows: readonly SidebarStatusSource[]): SidebarStatusCounts {
  let waiting = 0
  let failed = 0

  for (const row of rows) {
    if (row.dot === 'waiting') waiting += 1
    if (row.failed) failed += 1
  }

  return { waiting, failed }
}

export function hasStatusCounts(counts: SidebarStatusCounts): boolean {
  return counts.waiting > 0 || counts.failed > 0
}
