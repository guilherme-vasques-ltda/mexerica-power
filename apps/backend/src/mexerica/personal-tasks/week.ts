// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Why the plan of the week changed: each change of a task's due date or state is kept beside the
// list, and the week is read back from today's tasks. No title or note is kept here.
import type { Item, Operation } from './model'

export type PlanCause =
  | 'create'
  | 'edit'
  | 'restore'
  | 'complete'
  | 'reopen'
  | 'archive'
  | 'unarchive'
  | 'delete'
  | 'repeat'
/** When the task is due while it is open: a day, or the instant of a timed one. */
type Due = string | null
export type PlanChange = { at: string; taskId: string; cause: PlanCause; before: Due; after: Due }
/** Complete from `since` on: nothing after it was left out. */
export type PlanLog = { since: string; changes: PlanChange[] }
export type WeekView = { zone: string; weekStart: number }
type Movement = { taskId: string; cause: PlanCause; at: string }

/** Five weeks, and at most 4,000 rows: under 0.75 MB of the 16 MB a document holds. */
export const PLAN_LOG_MS = 35 * 86_400_000
export const MAX_PLAN_CHANGES = 4_000

function openDue(item: Item | undefined): Due {
  if (!item?.due || item.completedAt || item.archivedAt) return null

  return 'instant' in item.due ? item.due.instant : item.due.date
}

/** The log after one operation turned `previous` into `next`. */
export function recordPlan(
  log: PlanLog | undefined,
  previous: readonly Item[],
  next: readonly Item[],
  command: Operation,
  now: number,
): PlanLog {
  const at = new Date(now).toISOString()
  const earlier = new Map(previous.map((item) => [item.id, item]))
  const later = new Map(next.map((item) => [item.id, item]))
  const changes = [...(log?.changes ?? [])]

  for (const taskId of new Set([...earlier.keys(), ...later.keys()])) {
    const before = openDue(earlier.get(taskId))
    const after = openDue(later.get(taskId))

    if (before === after) continue
    const cause = command.kind.slice('item.'.length) as PlanCause

    // A repeating task that is completed stays open on its next date: done, then back.
    if (cause === 'complete' && before && after)
      changes.push(
        { at, taskId, cause, before, after: null },
        { at, taskId, cause: 'repeat', before: null, after },
      )
    else changes.push({ at, taskId, cause, before, after })
  }
  const oldest = new Date(now - PLAN_LOG_MS).toISOString()
  let dropped = Math.max(0, changes.length - MAX_PLAN_CHANGES)

  while (dropped < changes.length && changes[dropped]!.at < oldest) dropped += 1
  const cut = changes[dropped - 1]?.at
  const since = log?.since ?? at

  return { since: cut && cut > since ? cut : since, changes: changes.slice(dropped) }
}

function dayReader(zone: string) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  return (value: string) => (value.length === 10 ? value : format.format(new Date(value)))
}

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** The week of `now`: what came into its plan and what left it, overdue tasks included. */
export function weekPlan(
  items: readonly Item[],
  log: PlanLog | undefined,
  { zone, weekStart }: WeekView,
  now: number,
) {
  const dayOf = dayReader(zone)
  const today = dayOf(new Date(now).toISOString())
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  const start = addDays(today, -((weekday - weekStart + 7) % 7))
  const end = addDays(start, 6)
  const planned = (due: Due) => due !== null && dayOf(due) <= end
  const current = items.filter((item) => planned(openDue(item))).length
  const entries: Movement[] = []
  const exits: Movement[] = []

  for (const { at, taskId, cause, before, after } of log?.changes ?? []) {
    if (dayOf(at) < start || planned(before) === planned(after)) continue
    const into = planned(after) ? entries : exits

    into.push({ taskId, cause, at })
  }
  const partial = !log || dayOf(log.since) >= start

  return {
    start,
    end,
    since: log?.since ?? null,
    partial,
    ...(partial ? {} : { opening: current - entries.length + exits.length }),
    current,
    entries,
    exits,
  }
}
