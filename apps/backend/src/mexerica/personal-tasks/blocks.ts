// Time a person sets aside in the Agenda for one of their own tasks (MEP-714). A block is a plan,
// never a trigger: it lives in the person's private list, follows its task and starts nothing.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { followTaskState } from '../agenda/follow-task-state'

import { base, id, update } from './command'
import { advanceDue, civilDay, clockTime, timeZone } from './due'
import { conflict, notFound } from './errors'

import type { AgendaBlock, TaskState } from '../agenda/follow-task-state'

export const MAX_BLOCKS = 500
/** Finished blocks older than this leave the list when a new one is made. */
const KEEP_CLOSED_MS = 90 * 86_400_000

const blockTime = {
  start: z.object({ date: civilDay, time: clockTime, zone: timeZone }).strict(),
  minutes: z.number().int().min(5).max(1_440),
}

export const blockCommands = [
  z.object({ ...base, kind: z.literal('block.create'), taskId: id, ...blockTime }).strict(),
  z.object({ ...update, kind: z.literal('block.move'), ...blockTime }).strict(),
  z.object({ ...update, kind: z.literal('block.delete') }).strict(),
] as const

type BlockCommand = z.infer<(typeof blockCommands)[number]>
type Start = z.infer<typeof blockTime.start>

export type Block = AgendaBlock & {
  rev: number
  time: string
  zone: string
  offset: string
  instant: string
  minutes: number
}

type Task = { id: string; completedAt: string | null; archivedAt?: string | null }

/** A skipped hour moves forward and a repeated one takes its first instant: a plan never asks. */
function placed({ date, time, zone }: Start) {
  const at = advanceDue({ date, time, zone, offset: '', instant: '' }, date)

  if (!('instant' in at)) throw new Error('A block needs a time.')

  return at
}

function withRoom(blocks: readonly Block[], now: number): Block[] {
  const kept = blocks.filter(
    (block) => block.status === 'open' || Date.parse(block.instant) >= now - KEEP_CLOSED_MS,
  )

  if (kept.length >= MAX_BLOCKS)
    throw new AppError(
      409,
      'personal_tasks_blocks_full',
      'Too much time is set aside. Remove some of it first.',
    )

  return kept
}

function stateOf(task: Task): TaskState {
  if (task.archivedAt) return 'archived'

  return task.completedAt ? 'done' : 'open'
}

const isOpen = (task: Task) => stateOf(task) === 'open'

const dayIn = (now: number, zone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)

/** The blocks after their task went from `before` to `after`; each one's day is read in its own zone. */
export function followTask(
  blocks: readonly Block[],
  before: Task,
  after: Task,
  now: number,
  rev: number,
): Block[] {
  const transition = {
    taskId: after.id,
    from: stateOf(before),
    to: stateOf(after),
    at: after.completedAt ?? new Date(now).toISOString(),
    ...(before.completedAt ? { doneAt: before.completedAt } : {}),
  }
  const zones = new Set(blocks.map((block) => block.zone))
  const changes = new Map(
    [...zones].flatMap((zone) =>
      followTaskState(
        blocks.filter((block) => block.zone === zone),
        transition,
        dayIn(now, zone),
      ).map((change) => [change.id, change] as const),
    ),
  )

  return blocks.flatMap((block) => {
    const change = changes.get(block.id)

    if (!change) return [block]
    if (change.kind === 'remove') return []

    return [{ ...block, status: change.status, updatedAt: change.updatedAt, rev }]
  })
}

/**
 * A repeating task finished one occurrence: the time set aside before the next one belongs to the
 * finished copy and follows it; the rest stays with the series.
 */
export function followOccurrence(
  blocks: readonly Block[],
  seriesId: string,
  done: Task,
  next: string,
  now: number,
  rev: number,
): Block[] {
  const handed = blocks.map((block) =>
    block.taskId === seriesId && block.status === 'open' && block.date < next
      ? { ...block, taskId: done.id, rev }
      : block,
  )

  return followTask(handed, { ...done, completedAt: null }, done, now, rev)
}

/** One change to the time set aside: made, moved or removed, only while its task is open. */
export function applyBlock(
  snapshot: { revision: number; items: Task[]; blocks?: Block[] },
  command: BlockCommand,
  now: number,
) {
  const { revision: rev, blocks = [] } = snapshot
  const updatedAt = new Date(now).toISOString()
  const block = blocks.find((entry) => entry.id === command.id)
  const taskId = command.kind === 'block.create' ? command.taskId : block?.taskId
  const task = snapshot.items.find((item) => item.id === taskId)

  if (command.kind === 'block.create') {
    if (block) conflict()
    if (!task) return notFound()
    if (!isOpen(task)) conflict()
    const { id: blockId, minutes, start } = command

    snapshot.blocks = [
      ...withRoom(blocks, now),
      { id: blockId, rev, taskId: task.id, ...placed(start), minutes, status: 'open', updatedAt },
    ]

    return
  }
  if (block?.rev !== command.baseRev) conflict()
  if (command.kind === 'block.delete') {
    snapshot.blocks = blocks.filter((entry) => entry !== block)

    return
  }
  if (block.status !== 'open' || !task || !isOpen(task)) conflict()
  const moved: Block = {
    ...block,
    ...placed(command.start),
    minutes: command.minutes,
    updatedAt,
    rev,
  }

  snapshot.blocks = blocks.map((entry) => (entry === block ? moved : entry))
}
