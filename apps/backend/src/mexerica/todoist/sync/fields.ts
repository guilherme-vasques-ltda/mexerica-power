// A task of either side in one common shape, and back. The two are compared by these values only.
import { createHash } from 'node:crypto'

import { advanceDue } from '../../personal-tasks/due'

import { SYNC_FIELDS } from './types'

import type { HeldReason, SyncBase, SyncField } from './types'
import type { Due } from '../../personal-tasks/due'
import type { Item } from '../../personal-tasks/model'
import type { TodoistDue, TodoistTask } from '../api'

export type Values = { title: string; notes: string; priority: Item['priority']; due: Due }

const MAX_TITLE = 300
const MAX_NOTES = 2_000
/** Todoist's API counts priority from 1 (none) to 4 (urgent). */
const PRIORITIES = ['none', 'low', 'normal', 'high'] as const

export type Read = { ok: true; values: Values } | { ok: false; reason: HeldReason }

const held = (reason: HeldReason): Read => ({ ok: false, reason })

export function readLocal(item: Item): Read {
  if (item.repeat) return held('repeats')
  if (item.type === 'appointment') return held('appointment')

  return {
    ok: true,
    values: {
      title: item.title,
      notes: (item.notes ?? '').trim(),
      priority: item.priority,
      due: item.due,
    },
  }
}

/** The wall time of an instant in a zone, as My tasks writes it. */
function wallOf(instant: Date, zone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'longOffset',
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  )
  const offset = (parts.timeZoneName ?? '').replace(/^GMT/u, '') || '+00:00'

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    offset,
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/u
const WALL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/u

/** Todoist's date in My tasks' shape; undefined when it cannot be written there. */
function localDue(due: TodoistDue | null, zone: string): Due | undefined {
  if (!due) return null
  if (DAY.test(due.date)) return { date: due.date }
  try {
    if (due.date.endsWith('Z')) {
      const at = new Date(due.date)

      at.setUTCSeconds(0, 0)
      const where = due.timezone ?? zone

      return { ...wallOf(at, where), zone: where, instant: at.toISOString() }
    }
    const [, date, time] = WALL.exec(due.date) ?? []

    if (!date || !time) return undefined

    // A time with no zone is the person's own wall clock, wherever they are.
    return advanceDue({ date, time, zone, offset: '+00:00', instant: '' }, date)
  } catch {
    return undefined
  }
}

export function readRemote(task: TodoistTask, zone: string): Read {
  if (task.due?.is_recurring) return held('repeats')
  if (task.parent_id) return held('subtask')
  const title = task.content.trim()
  const notes = task.description.trim()
  const due = localDue(task.due, zone)

  if (title.length > MAX_TITLE || notes.length > MAX_NOTES) return held('too_long')
  if (!title || due === undefined) return held('date')

  return {
    ok: true,
    values: { title, notes, priority: PRIORITIES[task.priority - 1] ?? 'none', due },
  }
}

/** One value as text: what is compared, and what a conflict shows. */
export function textOf(values: Values, field: SyncField): string {
  if (field !== 'due') return values[field]
  if (!values.due) return ''

  return 'instant' in values.due ? values.due.instant : values.due.date
}

export const hash = (text: string) => createHash('sha256').update(text).digest('base64url')

export const hashOf = (values: Values, field: SyncField) => hash(textOf(values, field))

export const baseOf = (values: Values): Required<SyncBase> => ({
  title: hashOf(values, 'title'),
  notes: hashOf(values, 'notes'),
  priority: hashOf(values, 'priority'),
  due: hashOf(values, 'due'),
})

export const versionOf = (values: Values) =>
  hash(SYNC_FIELDS.map((field) => hashOf(values, field)).join())

const remoteDue = (due: Due) => {
  if (!due) return null
  if (!('instant' in due)) return { date: due.date }

  return { date: due.instant.replace(/\.\d{3}Z$/u, 'Z'), timezone: due.zone }
}

/** The chosen fields as Todoist's commands take them. */
export function remoteArgs(values: Values, fields: readonly SyncField[]): Record<string, unknown> {
  const args: Record<string, unknown> = {}

  if (fields.includes('title')) args.content = values.title
  if (fields.includes('notes')) args.description = values.notes
  if (fields.includes('priority')) args.priority = PRIORITIES.indexOf(values.priority) + 1
  if (fields.includes('due')) args.due = remoteDue(values.due)

  return args
}

/** All fields as My tasks' operations take them; what is only there is left out, and so kept. */
export const localFields = (values: Values, listId: string) => ({
  title: values.title,
  notes: values.notes,
  priority: values.priority,
  listId,
  due:
    values.due && 'instant' in values.due
      ? {
          date: values.due.date,
          time: values.due.time,
          zone: values.due.zone,
          offset: values.due.offset,
        }
      : values.due,
})
