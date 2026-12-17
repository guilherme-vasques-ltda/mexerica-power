import type { Item, Priority } from './contract'

type GroupKey = 'overdue' | 'timed' | 'flexible' | 'completed'
type Group = { key: GroupKey; items: Item[] }
const priority: Record<Priority, number> = { high: 3, normal: 2, low: 1, none: 0 }

function dateFormatter(zone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function dayIn(at: Date, zone: string): string {
  return dateFormatter(zone).format(at)
}

export function timeIn(instant: string, zone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(instant))
}

function sorted(
  { item: left, day: a }: { item: Item; day: string },
  { item: right, day: b }: { item: Item; day: string },
) {
  const time = (item: Item) => (item.due && 'instant' in item.due ? item.due.instant : '')

  return (
    a.localeCompare(b) ||
    time(left).localeCompare(time(right)) ||
    priority[right.priority] - priority[left.priority] ||
    left.id.localeCompare(right.id)
  )
}

export function groupTasks(
  items: readonly Item[],
  filter: string,
  today: string,
  zone: string,
): Group[] {
  const groups: Record<GroupKey, Item[]> = { overdue: [], timed: [], flexible: [], completed: [] }
  const nextWeek = new Date(`${today}T00:00:00Z`)

  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
  const until = nextWeek.toISOString().slice(0, 10)
  const formatter = dateFormatter(zone)
  const entries = items.map((item) => {
    const timed = Boolean(item.due && 'instant' in item.due)
    const day =
      item.due && 'instant' in item.due
        ? formatter.format(new Date(item.due.instant))
        : (item.due?.date ?? '')

    return { item, day, timed }
  })

  for (const { item, day, timed } of entries.sort(sorted)) {
    if (filter === 'completed') {
      if (item.completedAt) groups.completed.push(item)
      continue
    }
    if (item.completedAt || !matches(item, filter, day, today, until)) continue
    if (day && day < today) groups.overdue.push(item)
    else if (timed) groups.timed.push(item)
    else groups.flexible.push(item)
  }

  return (Object.entries(groups) as [GroupKey, Item[]][])
    .filter(([, rows]) => rows.length > 0)
    .map(([key, rows]) => ({ key, items: rows }))
}

function matches(item: Item, filter: string, day: string, today: string, until: string) {
  switch (filter) {
    case 'all':
      return true
    case 'undated':
      return !day
    case 'today':
      return Boolean(day) && day <= today
    case 'upcoming':
      return day > today && day <= until
    default:
      return item.listId === filter
  }
}
