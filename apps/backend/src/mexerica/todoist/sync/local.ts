// My tasks as the sync uses it: the same service and operations as the app, so a change made by the
// sync passes the same checks, and an edit the person made meanwhile is refused instead of lost.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { personalTasksEnabled } from '../../personal-tasks/availability'
import { INBOX } from '../../personal-tasks/model'
import { createPersonalTasksService, mongoPersonalTasks } from '../../personal-tasks/store'

import { localFields } from './fields'

import type { LocalOp } from './plan-types'
import type { Item, Operation, Snapshot } from '../../personal-tasks/model'
import type { Owner } from '../connections'

const service = () => createPersonalTasksService(mongoPersonalTasks, config.auth.jwtSecret ?? '')

const ownerOf = ({ teamId, userId }: Owner) => ({
  teamId,
  userId,
  server: config.auth.publicBaseUrl,
})

export const tasksOn = (owner: Owner) => personalTasksEnabled(owner)

export const readTasks = (owner: Owner): Promise<Snapshot> => service().snapshot(ownerOf(owner))

export async function listsOf(owner: Owner): Promise<{ id: string; name: string }[]> {
  if (!tasksOn(owner)) return []

  return (await readTasks(owner)).lists.map(({ id, name }) => ({ id, name }))
}

export const hasList = (snapshot: Snapshot, listId: string) =>
  listId === INBOX || snapshot.lists.some((list) => list.id === listId)

function operationFor(op: LocalOp, item: Item | undefined, listId: string): Operation | null {
  const base = { id: op.pair.localId, opId: `${String(Date.now())}-${randomUUID()}` }

  if (op.kind === 'create') {
    return { ...base, kind: 'item.create', fields: localFields(op.values, listId) }
  }
  if (!item) return null
  const target = { ...base, baseRev: item.rev }

  if (op.kind === 'update') {
    return { ...target, kind: 'item.edit', fields: localFields(op.values, listId) }
  }

  return { ...target, kind: op.kind === 'complete' ? 'item.complete' : 'item.reopen' }
}

export type LocalResult = 'done' | 'later' | 'full'

/** Applies one change; `later` when the person changed the task first, and the next round decides. */
export async function applyLocal(
  owner: Owner,
  op: LocalOp,
  items: Map<string, Item>,
  listId: string,
): Promise<LocalResult> {
  const item = items.get(op.pair.localId)
  const operation = operationFor(op, item, listId)

  if (!operation) return 'later'
  try {
    const { revision } = await service().apply(ownerOf(owner), operation)

    // Every operation stamps its task with the new revision, which the next one has to name.
    if (item) items.set(item.id, { ...item, rev: revision })

    return 'done'
  } catch (error) {
    if (!(error instanceof AppError)) throw error

    return error.code === 'personal_tasks_capacity' ? 'full' : 'later'
  }
}
