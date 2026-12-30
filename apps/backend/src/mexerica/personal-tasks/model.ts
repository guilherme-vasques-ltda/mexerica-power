import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { applyBlock, blockCommands, followOccurrence, followTask } from './blocks'
import { base, id, update } from './command'
import {
  completionNoticeCommand,
  recordTaskCompletion,
  removeCompletionNotice,
  setCompletionNotice,
} from './completion-notices'
import { advanceDue, civilDay, due, resolveDue } from './due'
import { capacity, conflict, notFound } from './errors'
import { meetingStep } from './meeting-links'
import { nextDay, occurrenceId } from './recurrence'
import { MAX_ITEMS, MAX_LISTS } from './snapshot'

import type { Due } from './due'
import type { Repeat } from './recurrence'
import type { Snapshot } from './snapshot'

export { emptySnapshot, MAX_RECEIPTS, RECEIPT_WINDOW_MS } from './snapshot'
export type { RecordState, Result, Snapshot } from './snapshot'

export const INBOX = 'inbox'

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
  z.object({ ...base, kind: z.literal('item.create'), fields, meetingStep }).strict(),
  z.object({ ...update, kind: z.literal('item.edit'), fields }).strict(),
  z.object({ ...update, kind: z.literal('item.complete') }).strict(),
  z.object({ ...update, kind: z.literal('item.reopen') }).strict(),
  z.object({ ...update, kind: z.literal('item.delete') }).strict(),
  z.object({ ...update, kind: z.literal('item.archive') }).strict(),
  z.object({ ...update, kind: z.literal('item.unarchive') }).strict(),
  completionNoticeCommand,
  ...blockCommands,
  z.object({ ...base, kind: z.literal('list.create'), name }).strict(),
  z.object({ ...update, kind: z.literal('list.rename'), name }).strict(),
  z.object({ ...update, kind: z.literal('list.move'), direction: z.enum(['up', 'down']) }).strict(),
  z.object({ ...update, kind: z.literal('list.delete'), moveToInbox: z.boolean() }).strict(),
])

type Fields = Omit<z.infer<typeof fields>, 'due' | 'repeat'> & { due: Due; repeat?: Repeat | null }
export type Item = Fields & {
  id: string
  rev: number
  completedAt: string | null
  archivedAt?: string | null
  seriesId?: string
  occurrence?: string
}
/** Puts a task back as it was; only the undo of a Bot's edit sends it, never a request (MEP-1983). */
type Restore = { kind: 'item.restore'; id: string; opId: string; baseRev: number; item: Item }
export type Operation = z.infer<typeof operation> | Restore
type ItemOperation = Extract<Operation, { kind: `item.${string}` }>
export type List = { id: string; rev: number; name: string; createdRev?: number }

/** A monthly series keeps its anchor day (31 stays 31 through February) unless its date or frequency changes. */
function anchorDay(resolved: NonNullable<Due>, next: Omit<Repeat, 'day'>, previous?: Item) {
  const kept = previous?.repeat
  const unchanged =
    kept?.every === next.every &&
    kept.interval === next.interval &&
    kept.day !== undefined &&
    previous?.due?.date === resolved.date

  return unchanged && kept?.day !== undefined ? kept.day : Number(resolved.date.slice(8, 10))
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
  const item = items[index]

  if (!item?.repeat || !item.due) return false
  const { repeat: series, due: current } = item
  const next = nextDay(current.date, series)

  if (series.until && next > series.until) return false
  const copyId = occurrenceId(item.id, current.date)

  if (items.some((entry) => entry.id === copyId)) conflict()
  if (items.length >= MAX_ITEMS) capacity()
  const { repeat: _repeat, ...rest } = item

  const done = {
    ...rest,
    id: copyId,
    seriesId: item.id,
    occurrence: current.date,
    completedAt: new Date(now).toISOString(),
    rev,
  }

  items.push(done)
  recordTaskCompletion(snapshot, item.id, done.id, done.completedAt)
  if (snapshot.blocks)
    snapshot.blocks = followOccurrence(snapshot.blocks, item.id, done, next, now, rev)
  items[index] = { ...item, due: advanceDue(current, next), rev }

  return true
}

function applyItem(
  snapshot: Snapshot,
  command: Exclude<ItemOperation, { kind: 'item.completion_notice' }>,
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
    case 'item.restore':
      items[index] = { ...command.item, id: item.id, rev }
      break
    case 'item.complete': {
      if (!item.completedAt && completeSeries(snapshot, index, now)) break
      const completedAt = item.completedAt ?? new Date(now).toISOString()

      items[index] = { ...item, completedAt, rev }
      if (!item.completedAt && !item.archivedAt)
        recordTaskCompletion(snapshot, item.id, item.id, completedAt)
      break
    }
    case 'item.archive':
      items[index] = { ...item, archivedAt: item.archivedAt ?? new Date(now).toISOString(), rev }
      removeCompletionNotice(snapshot, item.id, true)
      break
    case 'item.unarchive':
      items[index] = { ...item, archivedAt: null, rev }
      break
    case 'item.reopen':
      items[index] = { ...item, completedAt: null, rev }
      break
    case 'item.delete':
      items.splice(index, 1)
      removeCompletionNotice(snapshot, item.id)
      if (snapshot.blocks)
        snapshot.blocks = snapshot.blocks.filter((block) => block.taskId !== item.id)

      return
  }
  const after = items[index]

  if (snapshot.blocks && after) snapshot.blocks = followTask(snapshot.blocks, item, after, now, rev)
}

function applyList(snapshot: Snapshot, command: Extract<Operation, { kind: `list.${string}` }>) {
  const { lists, revision: rev } = snapshot
  const index = lists.findIndex((list) => list.id === command.id)
  const list = lists[index]

  if (command.kind === 'list.create') {
    if (list) conflict()
    if (lists.length >= MAX_LISTS) capacity()
    lists.push({ name: command.name, id: command.id, rev, createdRev: rev })

    return
  }
  if (!list) return notFound()
  if (list.rev !== command.baseRev) conflict()

  switch (command.kind) {
    case 'list.rename':
      lists[index] = { ...list, name: command.name, rev, createdRev: list.createdRev ?? list.rev }
      break
    case 'list.move': {
      const siblingIndex = index + (command.direction === 'up' ? -1 : 1)
      const sibling = lists[siblingIndex]

      if (!sibling) return conflict()
      lists[index] = { ...sibling, rev, createdRev: sibling.createdRev ?? sibling.rev }
      lists[siblingIndex] = { ...list, rev, createdRev: list.createdRev ?? list.rev }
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
  const next: Snapshot = {
    revision: snapshot.revision + 1,
    lists: [...snapshot.lists],
    items: [...snapshot.items],
    ...(snapshot.blocks ? { blocks: snapshot.blocks } : {}),
    ...(snapshot.completionNotices ? { completionNotices: snapshot.completionNotices } : {}),
  }

  switch (command.kind) {
    case 'list.create':
    case 'list.rename':
    case 'list.move':
    case 'list.delete':
      applyList(next, command)
      break
    case 'block.create':
    case 'block.move':
    case 'block.delete':
      applyBlock(next, command, now)
      break
    case 'item.completion_notice':
      setCompletionNotice(next, command)
      break
    case 'item.create':
    case 'item.edit':
    case 'item.restore':
    case 'item.complete':
    case 'item.reopen':
    case 'item.delete':
    case 'item.archive':
    case 'item.unarchive':
      applyItem(next, command, now)
  }

  return next
}
