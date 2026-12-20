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

type RowKeyed = {
  key: string
  parentKey?: string
}

/**
 * Each row's own status plus every sub-task under it, so a Bot row shows the
 * sum of its conversations and sub-tasks, including the ones its tree folds away.
 */
type StatusRow = SidebarStatusSource & RowKeyed

export function groupStatusCountsByRow(
  rows: readonly StatusRow[],
): Map<string, SidebarStatusCounts> {
  const byKey = new Map(rows.map((row) => [row.key, row]))
  const children = new Map<string, StatusRow[]>()

  for (const row of rows) {
    if (!row.parentKey || !byKey.has(row.parentKey)) continue
    children.set(row.parentKey, [...(children.get(row.parentKey) ?? []), row])
  }
  const totals = new Map<string, SidebarStatusCounts>()
  const walking = new Set<string>()
  const walk = (row: StatusRow): SidebarStatusCounts => {
    const done = totals.get(row.key)

    if (done) return done
    const own = countSidebarStatuses([row])

    if (walking.has(row.key)) return own

    walking.add(row.key)
    let waiting = own.waiting
    let failed = own.failed

    for (const child of children.get(row.key) ?? []) {
      const below = walk(child)

      waiting += below.waiting
      failed += below.failed
    }
    walking.delete(row.key)
    const total = { waiting, failed }

    totals.set(row.key, total)

    return total
  }

  for (const row of rows) walk(row)

  return totals
}
