import type { Snapshot } from '../personal-tasks/model'

export const GOAL_HISTORY = 60
export const GOAL_DAYS = 30
export const GOAL_CAPACITY = 20
export const MIN_CHECK_GAP = 60_000

export type GoalDirection = 'at_most' | 'at_least'
export type GoalSource = { kind: 'overdue'; listId: string } | { kind: 'manual' }

export const remaining = (target: number, direction: GoalDirection, value: number) =>
  Math.max(0, direction === 'at_most' ? value - target : target - value)

/** Counts records with a due time strictly before now, or a past civil due day in the selected zone. */
export function overdueCount(snapshot: Snapshot, listId: string, now: Date, timeZone: string) {
  if (listId !== 'inbox' && !snapshot.lists.some((list) => list.id === listId)) return null
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const named = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  const today = `${named.year}-${named.month}-${named.day}`

  return snapshot.items.filter((item) => {
    if (
      item.listId !== listId ||
      item.completedAt ||
      item.archivedAt ||
      item.type === 'appointment' ||
      !item.due
    )
      return false

    return 'instant' in item.due
      ? Date.parse(item.due.instant) < now.getTime()
      : item.due.date < today
  }).length
}
