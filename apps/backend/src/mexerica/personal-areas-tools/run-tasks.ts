// Edit an entry of My tasks, with its undo on record (MEP-1983). It never completes, archives, moves or deletes one.
import { AppError } from '@/lib/errors'

import { unrecorded } from '../act-alone/store'
import { operation } from '../personal-tasks/model'

import { opId, page, saved, valid } from './run-shared'

import type { Change, Run } from './run-shared'
import type { Item } from '../personal-tasks/model'

type Asked = {
  title?: string
  notes?: string
  priority?: Item['priority']
  date?: string | null
  time?: string | null
  timeZone?: string
}

/** The date as the area's operation takes it; what was not asked to change stays. */
function dueAfter({ due }: Item, { date, time, timeZone }: Asked) {
  if (date === null) return null
  const kept = due && 'time' in due ? due : undefined
  const day = date ?? due?.date
  const clock = time === null ? undefined : (time ?? kept?.time)

  if (!day) {
    if (time) throw new AppError(400, 'invalid_request', 'A time needs a date.')

    return null
  }
  if (!clock) return { date: day }
  const zone = timeZone ?? kept?.zone
  const same = kept?.date === day && kept.time === clock && kept.zone === zone

  return { date: day, time: clock, zone, ...(same ? { offset: kept.offset } : {}) }
}

const dueText = (due: { date: string; time?: string } | null) =>
  due ? [due.date, due.time].filter(Boolean).join(' ') : ''

export const TASKS_RUN = {
  async personal_task_update(owner, data, store, from) {
    const asked = data as Asked & { id: string }
    const { items } = await store.tasks.snapshot(owner)
    const item = items.find(({ id }) => id === asked.id)

    if (!item || item.completedAt || item.archivedAt)
      throw new AppError(
        404,
        'not_found',
        'No open task with this id. Look it up with personal_tasks_list.',
      )
    const title = asked.title ?? item.title
    const notes = asked.notes ?? item.notes
    const priority = asked.priority ?? item.priority
    const due = dueAfter(item, asked)
    const changes: Change[] = [
      { field: 'title', from: item.title, to: title },
      { field: 'notes', from: item.notes ?? '', to: notes ?? '' },
      { field: 'priority', from: item.priority, to: priority },
      { field: 'due', from: dueText(item.due), to: dueText(due) },
    ]
      .filter((change) => change.from !== change.to)
      .map((change) => ({
        ...change,
        from: change.from.slice(0, 200),
        to: change.to.slice(0, 200),
      }))
    const open = page(owner, 'personal-tasks')
    const zoneChanged =
      due && 'zone' in due && item.due && 'zone' in item.due && due.zone !== item.due.zone

    if (!changes.length && !zoneChanged)
      return { unchanged: { area: 'tasks', id: item.id, title, open } }

    if (!from?.actor) throw unrecorded()
    const command = valid(operation, {
      kind: 'item.edit',
      id: item.id,
      baseRev: item.rev,
      opId: opId(),
      fields: {
        title,
        ...(notes === undefined ? {} : { notes }),
        listId: item.listId,
        priority,
        due,
      },
    })
    const { acted } = await saved(
      from,
      { kind: 'task', title, target: item.id, before: item, changes, strict: true },
      async () => (await store.tasks.apply(owner, command)).revision,
    )

    // Not `updated`: an app from before this tool reads that as a task it just created.
    return {
      edited: {
        area: 'tasks',
        id: item.id,
        title,
        ...(due ? { due } : {}),
        open,
        changes,
        ...acted,
      },
    }
  },
} satisfies Record<string, Run>
