import { users } from '@/lib/identity/shared'

import {
  absent,
  eligible,
  readTask,
  relation,
  sharedTaskDeadlineDue,
  sideOf,
  taskAccess,
  teamLimit,
  visible,
} from './access'
import { sharedTasks } from './collection'

import type { Actor } from './access'
import type { SharedTask } from './collection'
import type { NuphosUserDoc } from '@/lib/identity/shared'
import type { ObjectId } from 'mongodb'

const label = (user: Pick<NuphosUserDoc, 'name' | 'username'>) => user.name || user.username || null

export async function taskRecipients(actor: Actor, confirmSession: () => Promise<unknown>) {
  const { team, counterpart } = await taskAccess(actor)
  const binding = eligible(team, counterpart)

  if (!binding) return []
  const person = await users().findOne(
    { _id: counterpart, deletedAt: { $exists: false } },
    { projection: { name: 1, username: 1 } },
  )
  const name = person && label(person)

  await confirmSession()
  await taskAccess(actor)
  if (!name || (await sharedTaskDeadlineDue([actor.userId, counterpart]))) return []

  return [{ id: counterpart.toHexString(), name, joinedAt: binding.joinedAt.toISOString() }]
}

async function present(rows: SharedTask[], actor: Actor, confirmSession: () => Promise<unknown>) {
  const ids = rows.flatMap((row) => [row.sender.userId, row.assignee.userId])
  const activePeople = await users()
    .find(
      { _id: { $in: ids }, deletedAt: { $exists: false } },
      { projection: { name: 1, username: 1 } },
    )
    .toArray()
  const people = new Map(activePeople.map((u) => [u._id.toHexString(), label(u)]))

  await confirmSession()
  const { binding, counterpart } = await taskAccess(actor)
  const current = await sharedTasks()
    .find({ ...visible(actor, binding), _id: { $in: rows.map((row) => row._id) } })
    .sort({ updatedAt: -1, _id: -1 })
    .limit(teamLimit)
    .toArray()

  if (await sharedTaskDeadlineDue([actor.userId, counterpart])) return []

  return current.flatMap((row) => {
    const from = row.sender.userId.toHexString()
    const to = row.assignee.userId.toHexString()

    if (!people.has(from) || !people.has(to)) return []
    const side = sideOf(row, actor)

    return [
      {
        id: row._id.toHexString(),
        side: relation(side),
        sender: people.get(from) ?? null,
        assignee: people.get(to) ?? null,
        title: row.title,
        description: row.description,
        status: row.status,
        revision: row.revision,
        updatedAt: row.updatedAt.toISOString(),
        unseen: row[side].seenVersion < row.revision,
        history: row.history,
      },
    ]
  })
}

export async function taskList(actor: Actor, confirmSession: () => Promise<unknown>) {
  const { binding } = await taskAccess(actor)
  const rows = await sharedTasks()
    .find(visible(actor, binding))
    .sort({ updatedAt: -1, _id: -1 })
    .limit(teamLimit)
    .toArray()

  return present(rows, actor, confirmSession)
}

export async function taskDetail(
  actor: Actor,
  id: ObjectId,
  confirmSession: () => Promise<unknown>,
) {
  const { binding } = await taskAccess(actor)
  const [entry] = await present([await readTask(actor, binding, id)], actor, confirmSession)

  if (!entry) throw absent()

  return entry
}
