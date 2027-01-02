// The person's own dated things on the calendar grid: one-time reminders still to come and the
// due dates of their open personal tasks, from the owner's existing routes, and the time they set
// aside for a task, the only one of these changed here.
import type { Block, Item } from '../personal-tasks/contract.ts'

export type ReminderRow = {
  id: string
  sessionId: string
  text: string
  dueAt: string
  kind: 'text' | 'task'
}

export type ReminderOccurrence = {
  key: string
  reminder: ReminderRow
  start: Date
  status: 'scheduled'
  color: string
}

export type TaskOccurrence = {
  key: string
  task: Item
  start: Date
  /** A task due on a day with no time: it shows above the hours, not at midnight. */
  allDay: boolean
  /** Present on time set aside for the task; absent on its due date. */
  block?: Block
  status: 'scheduled' | 'done'
  color: string
}

/** The filters' source of what is the person's own and not a Bot's. */
export const PERSONAL_SOURCE = 'personal'

export const reminderSourceId = (row: Pick<ReminderRow, 'id'>) => `reminder:${row.id}`

export const reminderSourceItems = (rows: readonly ReminderRow[]) =>
  rows.map((row) => ({ id: reminderSourceId(row), targetSessionId: row.sessionId }))

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/**
 * The reminders still to come, read defensively: an alarm only wakes a Bot (a loop's check, a
 * task's alarm) and is not the person's reminder, and a row this app does not understand is left out.
 */
export function parseReminders(value: unknown): ReminderRow[] | null {
  const list = (value as { reminders?: unknown } | null)?.reminders

  if (!Array.isArray(list)) return null

  return list.flatMap((entry: unknown) => {
    const row = entry as Record<string, unknown> | null

    if (
      !row ||
      !text(row.id) ||
      !text(row.sessionId) ||
      !text(row.text) ||
      !text(row.dueAt) ||
      Number.isNaN(Date.parse(row.dueAt)) ||
      row.status !== 'pending' ||
      (row.kind !== 'text' && row.kind !== 'task')
    )
      return []

    return [
      { id: row.id, sessionId: row.sessionId, text: row.text, dueAt: row.dueAt, kind: row.kind },
    ]
  })
}

export function reminderOccurrences(
  rows: readonly ReminderRow[],
  start: Date,
  end: Date,
  colorOf: (row: ReminderRow) => string = reminderSourceId,
): ReminderOccurrence[] {
  return rows.flatMap((reminder) => {
    const at = new Date(reminder.dueAt)

    return at >= start && at < end
      ? [
          {
            key: reminderSourceId(reminder),
            reminder,
            start: at,
            status: 'scheduled' as const,
            color: colorOf(reminder),
          },
        ]
      : []
  })
}

/** The local midnight of a civil day such as 2026-12-18. */
export function localDay(date: string): Date {
  const [year, month, day] = date.split('-').map(Number)

  return new Date(year, month - 1, day)
}

/** Each open task with a due date in [start, end); done and archived tasks have none. */
export function taskOccurrences(
  items: readonly Item[],
  start: Date,
  end: Date,
  color = PERSONAL_SOURCE,
): TaskOccurrence[] {
  return items.flatMap((task) => {
    if (!task.due || task.completedAt || task.archivedAt) return []
    const allDay = !('instant' in task.due)
    const at = allDay
      ? localDay(task.due.date)
      : new Date((task.due as { instant: string }).instant)

    return !Number.isNaN(at.getTime()) && at >= start && at < end
      ? [{ key: `task:${task.id}`, task, start: at, allDay, status: 'scheduled' as const, color }]
      : []
  })
}

/** The time set aside for the person's tasks in [start, end): still planned, or done with its task. */
export function blockOccurrences(
  blocks: readonly Block[],
  items: readonly Item[],
  start: Date,
  end: Date,
  color = PERSONAL_SOURCE,
): TaskOccurrence[] {
  const tasks = new Map(items.map((item) => [item.id, item]))

  return blocks.flatMap((block) => {
    const task = tasks.get(block.taskId)
    const at = new Date(block.instant)

    if (!task || block.status === 'skipped' || at < start || at >= end) return []

    return [
      {
        key: `block:${block.id}`,
        task,
        block,
        start: at,
        allDay: false,
        status: block.status === 'done' ? ('done' as const) : ('scheduled' as const),
        color,
      },
    ]
  })
}
