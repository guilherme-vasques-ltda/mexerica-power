import { useMemo } from 'react'

import { matchingTasks } from './filters'
import { groupTasks, todayProgress } from './groups'
import { reservedOn } from './reserved'

import type { Snapshot } from './contract'

/** What the page lists and counts: today's reserved time, the visible groups and the ring. */
export function useTaskView(
  { items, blocks }: Snapshot,
  search: string,
  show: string,
  today: string,
  zone: string,
) {
  const reserved = useMemo(() => reservedOn(blocks ?? [], today, zone), [blocks, today, zone])
  const matching = useMemo(() => matchingTasks(items, search), [items, search])
  const groups = useMemo(
    () => groupTasks(matching, show, today, zone, reserved),
    [matching, show, today, zone, reserved],
  )
  const progress = useMemo(() => todayProgress(items, today, zone), [items, today, zone])

  return { reserved, groups, progress }
}
