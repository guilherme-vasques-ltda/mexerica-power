import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { nextDay, occurrenceId } from './recurrence'

import type { Repeat } from './recurrence'

export const INBOX = 'inbox'
export const RECEIPT_WINDOW_MS = 86_400_000
export const MAX_RECEIPTS = 4_000
const MAX_LISTS = 50
const MAX_ITEMS = 500

const civilDay = z
  .string()
  .regex(/^[1-9]\d{3}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)

    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  })
const due = z.union([
  z.null(),
  z.object({ date: civilDay }).strict(),
  z
    .object({
      date: civilDay,
      time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u),
      zone: z
        .string()
        .min(1)
        .max(64)
        .regex(/^[A-Za-z][A-Za-z0-9_+/-]*$/u),
      offset: z
        .string()
        .regex(/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/u)
        .optional(),
    })
    .strict(),
])

const id = z.string().uuid()
const base = {
  id,
  opId: z.string().regex(/^\d{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
}
const update = { ...base, baseRev: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }
const name = z.string().trim().min(1).max(100)
const repeat = z
  .object({
    every: z.enum(['day', 'week', 'month']),
    interval: z.number().int().min(1).max(30),
    until: civilDay.optional(),
  })
  .strict()
const fields = z
  .object({
    title: z.string().trim().min(1).max(300),
    notes: z.string().max(2_000).optional(),
    listId: z.union([z.literal(INBOX), id]),
    priority: z.enum(['none', 'low', 'normal', 'high']),
    due,
    type: z.enum(['task', 'appointment']).optional(),
    area: z.enum(['personal', 'work']).nullable().optional(),
    repeat: repeat.nullable().optional(),
  })
  .strict()

export const operation = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('item.create'), fields }).strict(),
  z.object({ ...update, kind: z.literal('item.edit'), fields }).strict(),
  z.object({ ...update, kind: z.literal('item.complete') }).strict(),
  z.object({ ...update, kind: z.literal('item.reopen') }).strict(),
  z.object({ ...update, kind: z.literal('item.delete') }).strict(),
  z.object({ ...update, kind: z.literal('item.archive') }).strict(),
  z.object({ ...update, kind: z.literal('item.unarchive') }).strict(),
  z.object({ ...base, kind: z.literal('list.create'), name }).strict(),
  z.object({ ...update, kind: z.literal('list.rename'), name }).strict(),
  z.object({ ...update, kind: z.literal('list.move'), direction: z.enum(['up', 'down']) }).strict(),
  z.object({ ...update, kind: z.literal('list.delete'), moveToInbox: z.boolean() }).strict(),
])

export type Operation = z.infer<typeof operation>
type Due =
  | null
  | { date: string }
  | { date: string; time: string; zone: string; offset: string; instant: string }
type Fields = Omit<z.infer<typeof fields>, 'due' | 'repeat'> & { due: Due; repeat?: Repeat | null }
export type Item = Fields & {
  id: string
  rev: number
  completedAt: string | null
  archivedAt?: string | null
  seriesId?: string
  occurrence?: string
}
export type List = { id: string; rev: number; name: string }
export type Snapshot = { revision: number; lists: List[]; items: Item[] }
export type Result = { revision: number }
export type Receipt = { opId: string; fingerprint: string; result: Result }
export type RecordState = Snapshot & { receipts: Receipt[] }
export const emptySnapshot = (): Snapshot => ({ revision: 0, lists: [], items: [] })

export function notFound(): never {
  throw new AppError(404, 'not_found', 'Not found')
}

function conflict(): never {
  throw new AppError(
    409,
    'personal_tasks_conflict',
    'This entry has changed. Reload and try again.',
  )
}

export function capacity(): never {
  throw new AppError(
    409,
    'personal_tasks_capacity',
    'The personal tasks pilot limit has been reached.',
  )
}

function clockError(details?: { offsets: string[] }): never {
  throw new AppError(
    400,
    'personal_tasks_clock',
    'Choose a valid local time and time zone.',
    details,
  )
}

function wallCandidates(date: string, time: string, zone: string) {
  let formatter: Intl.DateTimeFormat

  try {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      timeZoneName: 'longOffset',
    })
  } catch {
    return clockError()
  }

  const wall = Date.parse(`${date}T${time}:00Z`)
  const hour = 3_600_000
  const offsets = new Set<string>()
  const offsetAt = (at: number) => {
    const label = formatter.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value

    return label === 'GMT' ? '+00:00' : (label?.replace(/^GMT/u, '') ?? '+00:00')
  }

  for (const hours of [-48, -24, 0, 24, 48]) offsets.add(offsetAt(wall + hours * hour))

  const candidates = [...offsets]
    .flatMap((offset) => {
      const at = Date.parse(`${date}T${time}:00${offset}`)

      return Number.isFinite(at) && offsetAt(at) === offset ? [{ offset, at }] : []
    })
    .sort((a, b) => a.at - b.at)

  return { candidates, before: offsetAt(wall - 24 * hour) }
}

function resolveDue(value: z.infer<typeof due>): Due {
  if (!value || !('time' in value)) return value
  const { date, time, zone } = value
  const { candidates } = wallCandidates(date, time, zone)
  const single = candidates.length === 1 ? candidates[0] : undefined
  const selected = value.offset
    ? candidates.find((option) => option.offset === value.offset)
    : single

  if (!selected) return clockError({ offsets: candidates.map((option) => option.offset) })

  return { date, time, zone, offset: selected.offset, instant: new Date(selected.at).toISOString() }
}

/** The next occurrence keeps the series' wall time; a repeated hour takes its first instant and a skipped hour moves forward by the gap. */
function advanceDue(current: NonNullable<Due>, date: string): NonNullable<Due> {
  if (!('time' in current)) return { date }
  const { time, zone } = current
  const { candidates, before } = wallCandidates(date, time, zone)
  const first = candidates[0]

  if (first)
    return { date, time, zone, offset: first.offset, instant: new Date(first.at).toISOString() }
  const at = Date.parse(`${date}T${time}:00${before}`)

  return { date, time, zone, offset: before, instant: new Date(at).toISOString() }
}

/** A monthly series keeps its anchor day (31 stays 31 through February) unless its date or frequency changes. */
function anchorDay(resolved: NonNullable<Due>, next: Omit<Repeat, 'day'>, previous?: Item) {
  const kept = previous?.repeat
  const unchanged =
    kept?.every === next.every &&
    kept.interval === next.interval &&
    kept.day !== undefined &&
    previous?.due?.date === resolved.date

  return unchanged ? (kept.day as number) : Number(resolved.date.slice(8, 10))
}

function seriesRepeat(
  input: z.infer<typeof repeat> | null | undefined,
  resolved: Due,
  previous?: Item,
): Repeat | null {
  if (!input) return null
  if (!resolved) throw new AppError(400, 'personal_tasks_repeat', 'A repeating task needs a date.')
  if (input.until && input.until < resolved.date)
    throw new AppError(400, 'personal_tasks_repeat', 'The repeat ends before the first date.')

  return input.every === 'month'
    ? { ...input, day: anchorDay(resolved, input, previous) }
    : { ...input }
}

function itemFields(snapshot: Snapshot, input: z.infer<typeof fields>, previous?: Item): Fields {
  if (input.listId !== INBOX && !snapshot.lists.some((list) => list.id === input.listId)) notFound()
  const resolved = resolveDue(input.due)
  const result: Fields = { ...input, due: resolved }

  if (!('type' in input) && previous?.type !== undefined) result.type = previous.type
  if (!('area' in input) && previous?.area !== undefined) result.area = previous.area
  if ('repeat' in input) result.repeat = seriesRepeat(input.repeat, resolved, previous)
  else if (previous?.repeat) {
    if (!resolved)
      throw new AppError(400, 'personal_tasks_repeat', 'A repeating task needs a date.')
    result.repeat =
      previous.repeat.every === 'month'
        ? { ...previous.repeat, day: anchorDay(resolved, previous.repeat, previous) }
        : previous.repeat
  }

  return result
}

function completeSeries(snapshot: Snapshot, index: number, now: number) {
  const { items, revision: rev } = snapshot
  const item = items[index] as Item
  const { repeat: series, due: current } = item

  if (!series || !current) return false
  const next = nextDay(current.date, series)

  if (series.until && next > series.until) return false
  const copyId = occurrenceId(item.id, current.date)

  if (items.some((entry) => entry.id === copyId)) conflict()
  if (items.length >= MAX_ITEMS) capacity()
  const { repeat: _repeat, ...rest } = item

  items.push({
    ...rest,
    id: copyId,
    seriesId: item.id,
    occurrence: current.date,
    completedAt: new Date(now).toISOString(),
    rev,
  })
  items[index] = { ...item, due: advanceDue(current, next), rev }

  return true
}

function applyItem(
  snapshot: Snapshot,
  command: Extract<Operation, { kind: `item.${string}` }>,
  now: number,
) {
  const { items, revision: rev } = snapshot
  const index = items.findIndex((item) => item.id === command.id)
  const item = items[index]

  if (command.kind === 'item.create') {
    if (item) conflict()
    if (items.length >= MAX_ITEMS) capacity()
    items.push({ ...itemFields(snapshot, command.fields), id: command.id, rev, completedAt: null })

    return
  }
  if (!item) return notFound()
  if (item.rev !== command.baseRev) conflict()

  switch (command.kind) {
    case 'item.edit':
      items[index] = {
        ...itemFields(snapshot, command.fields, item),
        id: item.id,
        completedAt: item.completedAt,
        ...(item.archivedAt ? { archivedAt: item.archivedAt } : {}),
        ...(item.seriesId ? { seriesId: item.seriesId, occurrence: item.occurrence } : {}),
        rev,
      }
      break
    case 'item.complete':
      if (!item.completedAt && completeSeries(snapshot, index, now)) break
      items[index] = { ...item, completedAt: item.completedAt ?? new Date(now).toISOString(), rev }
      break
    case 'item.archive':
      items[index] = { ...item, archivedAt: item.archivedAt ?? new Date(now).toISOString(), rev }
      break
    case 'item.unarchive':
      items[index] = { ...item, archivedAt: null, rev }
      break
    case 'item.reopen':
      items[index] = { ...item, completedAt: null, rev }
      break
    case 'item.delete':
      items.splice(index, 1)
      break
  }
}

function applyList(snapshot: Snapshot, command: Extract<Operation, { kind: `list.${string}` }>) {
  const { lists, revision: rev } = snapshot
  const index = lists.findIndex((list) => list.id === command.id)
  const list = lists[index]

  if (command.kind === 'list.create') {
    if (list) conflict()
    if (lists.length >= MAX_LISTS) capacity()
    lists.push({ name: command.name, id: command.id, rev })

    return
  }
  if (!list) return notFound()
  if (list.rev !== command.baseRev) conflict()

  switch (command.kind) {
    case 'list.rename':
      lists[index] = { ...list, name: command.name, rev }
      break
    case 'list.move': {
      const siblingIndex = index + (command.direction === 'up' ? -1 : 1)
      const sibling = lists[siblingIndex]

      if (!sibling) return conflict()
      lists[index] = { ...sibling, rev }
      lists[siblingIndex] = { ...list, rev }
      break
    }
    case 'list.delete':
      if (snapshot.items.some((item) => item.listId === command.id) && !command.moveToInbox)
        throw new AppError(409, 'personal_tasks_list_not_empty', 'Move the items to Inbox first.')
      snapshot.items = snapshot.items.map((item) =>
        item.listId === command.id ? { ...item, listId: INBOX, rev } : item,
      )
      lists.splice(index, 1)
      break
  }
}

export function apply(snapshot: Snapshot, command: Operation, now: number): Snapshot {
  const next = {
    revision: snapshot.revision + 1,
    lists: [...snapshot.lists],
    items: [...snapshot.items],
  }

  switch (command.kind) {
    case 'list.create':
    case 'list.rename':
    case 'list.move':
    case 'list.delete':
      applyList(next, command)
      break
    case 'item.create':
    case 'item.edit':
    case 'item.complete':
    case 'item.reopen':
    case 'item.delete':
    case 'item.archive':
    case 'item.unarchive':
      applyItem(next, command, now)
  }

  return next
}
