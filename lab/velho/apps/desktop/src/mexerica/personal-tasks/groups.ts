import type { Block, Item, Priority } from './contract'

export type GroupKey =
  'overdue' | 'timed' | 'reserved' | 'flexible' | 'later' | 'completed' | 'archived'
/** The time reserved today, by task: see `reservedOn`. */
export type Reserved = ReadonlyMap<string, readonly Block[]>
type Group = { key: GroupKey; items: Item[] }
const priority: Record<Priority, number> = { high: 3, normal: 2, low: 1, none: 0 }

const formatters = new Map<string, { day: Intl.DateTimeFormat; time: Intl.DateTimeFormat }>()

/** Kept per time zone: building a formatter for every task costs more than drawing the list. */
function formattersIn(zone: string) {
  let kept = formatters.get(zone)

  if (!kept) {
    kept = {
      day: new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
      time: new Intl.DateTimeFormat(undefined, {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    }
    formatters.set(zone, kept)
  }

  return kept
}

export function dayIn(at: Date, zone: string): string {
  return formattersIn(zone).day.format(at)
}

export function timeIn(instant: string, zone: string): string {
  return formattersIn(zone).time.format(new Date(instant))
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
  reserved: Reserved = new Map(),
): Group[] {
  const groups: Record<GroupKey, Item[]> = {
    overdue: [],
    timed: [],
    reserved: [],
    flexible: [],
    later: [],
    completed: [],
    archived: [],
  }
  const until = weekEnd(today)
  const formatter = formattersIn(zone).day
  const entries = items.map((item) => {
    const timed = Boolean(item.due && 'instant' in item.due)
    const day =
      item.due && 'instant' in item.due
        ? formatter.format(new Date(item.due.instant))
        : (item.due?.date ?? '')

    return { item, day, timed }
  })

  const horizon = filter === 'upcoming' ? until : today

  for (const { item, day, timed } of entries.sort(sorted)) {
    if (filter === 'archived') {
      if (item.archivedAt) groups.archived.push(item)
      continue
    }
    if (item.archivedAt) continue
    if (filter === 'today' && item.completedAt && countsToday(item, day, today, zone)) {
      groups.completed.push(item)
      continue
    }
    if (filter === 'completed') {
      if (item.completedAt) groups.completed.push(item)
      continue
    }
    if (item.completedAt) continue
    if (!matches(item, filter, day, today, until)) {
      if (filter === 'today' && reserved.has(item.id)) groups.reserved.push(item)
      continue
    }
    if (day && day < today) groups.overdue.push(item)
    else if (day > horizon) groups.later.push(item)
    else if (timed) groups.timed.push(item)
    else groups.flexible.push(item)
  }

  const start = (item: Item) => reserved.get(item.id)?.[0]?.instant ?? ''

  groups.reserved.sort((left, right) => start(left).localeCompare(start(right)))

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

function countsToday(item: Item, day: string, today: string, zone: string) {
  return (
    day === today ||
    Boolean(
      day &&
      item.occurrence === today &&
      item.completedAt &&
      dayIn(new Date(item.completedAt), zone) === today,
    )
  )
}

/** Done and total among today's tasks, for the progress bar. */
export function todayProgress(items: readonly Item[], today: string, zone: string) {
  const formatter = formattersIn(zone).day
  let done = 0
  let total = 0

  for (const item of items) {
    if (item.archivedAt || !item.due) continue
    const day = 'instant' in item.due ? formatter.format(new Date(item.due.instant)) : item.due.date

    if (countsToday(item, day, today, zone)) {
      total += 1
      if (item.completedAt) done += 1
    }
  }

  return { done, total }
}

function weekEnd(today: string) {
  const nextWeek = new Date(`${today}T00:00:00Z`)

  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)

  return nextWeek.toISOString().slice(0, 10)
}

export function filterCounts(
  items: readonly Item[],
  today: string,
  zone: string,
  reserved: Reserved = new Map(),
) {
  const counts: Record<string, number> = {
    today: 0,
    upcoming: 0,
    all: 0,
    undated: 0,
    completed: 0,
    archived: 0,
  }
  const until = weekEnd(today)

  for (const item of items) {
    if (item.archivedAt) counts.archived++
    else if (item.completedAt) counts.completed++
    else {
      const day =
        item.due && 'instant' in item.due
          ? dayIn(new Date(item.due.instant), zone)
          : (item.due?.date ?? '')

      for (const key of ['today', 'upcoming', 'all', 'undated']) {
        if (matches(item, key, day, today, until) || (key === 'today' && reserved.has(item.id)))
          counts[key]++
      }
    }
  }

  return counts
}
