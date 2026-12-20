// Mexerica Agenda (MEP-714): how a task's agenda blocks follow the task.
// Pure and deterministic: it reads the blocks and the transition and returns
// the changes to make, in a stable order; it stores nothing.

export type TaskState = 'open' | 'done' | 'cancelled' | 'archived'

export type AgendaBlockStatus = 'open' | 'done' | 'skipped'

export type AgendaBlock = {
  id: string
  taskId: string
  /** The day the block is planned for, YYYY-MM-DD in the owner's time zone. */
  date: string
  status: AgendaBlockStatus
  /** ISO time of the block's last change. */
  updatedAt: string
}

export type TaskTransition = {
  taskId: string
  from: TaskState
  to: TaskState
  /** ISO time of this transition, stamped on every block it changes. */
  at: string
  /** On a reopen: the ISO time the task was marked done. */
  doneAt?: string
}

export type BlockChange =
  | { kind: 'update'; id: string; status: AgendaBlockStatus; updatedAt: string }
  | { kind: 'remove'; id: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/

function assertDay(value: string): void {
  if (!DAY.test(value))
    throw new Error(`Agenda day must be YYYY-MM-DD, got ${JSON.stringify(value)}`)
}

const byDateThenId = (a: AgendaBlock, b: AgendaBlock) =>
  a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)

/**
 * - done: open blocks up to today close as done; open blocks after today go away;
 * - cancelled or archived: every open block is skipped;
 * - done back to open: only today's block closed by that completion reopens.
 */
export function followTaskState(
  blocks: readonly AgendaBlock[],
  transition: TaskTransition,
  today: string,
): BlockChange[] {
  assertDay(today)
  const own = blocks.filter((block) => block.taskId === transition.taskId)

  for (const block of own) assertDay(block.date)
  const sorted = [...own].sort(byDateThenId)
  const { to, from, at } = transition

  if (to === from) return []
  if (to === 'done') {
    const open = sorted.filter((block) => block.status === 'open')

    return [
      ...open
        .filter((block) => block.date <= today)
        .map((block): BlockChange => ({
          kind: 'update',
          id: block.id,
          status: 'done',
          updatedAt: at,
        })),
      ...open
        .filter((block) => block.date > today)
        .map((block): BlockChange => ({ kind: 'remove', id: block.id })),
    ]
  }
  if (to === 'cancelled' || to === 'archived')
    return sorted
      .filter((block) => block.status === 'open')
      .map((block) => ({ kind: 'update', id: block.id, status: 'skipped', updatedAt: at }))
  if (to === 'open' && from === 'done' && transition.doneAt)
    return sorted
      .filter(
        (block) =>
          block.status === 'done' && block.date === today && block.updatedAt === transition.doneAt,
      )
      .map((block) => ({ kind: 'update', id: block.id, status: 'open', updatedAt: at }))

  return []
}
