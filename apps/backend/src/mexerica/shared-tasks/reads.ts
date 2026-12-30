import { users } from '@/lib/identity/shared'

import {
  absent,
  canShareTasks,
  readTask,
  relation,
  sharedTasksDueAccounts,
  sideOf,
  taskAccess,
  teamLimit,
  visible,
} from './access'
import { sharedTasks } from './collection'
import { questionBindingsCurrent } from './person-question'

import type { Actor } from './access'
import type { SharedTask } from './collection'
import type { NuphosUserDoc } from '@/lib/identity/shared'
import type { ObjectId } from 'mongodb'

const internalId = /^(?:[0-9a-f]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/iu
const publicHandle = (username?: string) =>
  typeof username === 'string' &&
  /^[a-z0-9_-]{1,36}$/iu.test(username) &&
  !internalId.test(username)
    ? username
    : undefined

function safeLabel(person: Pick<NuphosUserDoc, 'name' | 'username'>, mayUseHandle: boolean) {
  const handle = mayUseHandle ? publicHandle(person.username) : undefined
  const display = person.name?.trim()
  const name = display && !display.includes('@') && !internalId.test(display) ? display : handle

  return name ? { name, handle } : null
}

const nameKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()

function nameCounts(rows: { name: string }[]) {
  const counts = new Map<string, number>()

  for (const { name } of rows) {
    const key = nameKey(name)

    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  return counts
}

function disambiguateLabels<T extends { name: string; handle?: string }>(rows: T[]) {
  const counts = nameCounts(rows)
  const options = rows.flatMap(({ handle, ...row }) => {
    if (counts.get(nameKey(row.name)) === 1) return [row]
    if (!handle) return []

    return [{ ...row, name: `${row.name} (@${handle})` }]
  })
  const optionCounts = nameCounts(options)

  return options.filter(({ name }) => optionCounts.get(nameKey(name)) === 1)
}

export async function taskRecipients(actor: Actor, confirmSession: () => Promise<unknown>) {
  await confirmSession()
  const { team, counterpart } = await taskAccess(actor)
  const allowed = (id: ObjectId) =>
    !id.equals(actor.userId) && (!counterpart || id.equals(counterpart))
  const members = team.members.filter((member) => canShareTasks(member) && allowed(member.userId))
  const ids = members.map(({ userId }) => userId)
  const people = await activePeople(ids)

  await confirmSession()
  const current = await taskAccess(actor)
  const due = await sharedTasksDueAccounts([actor.userId, ...ids])

  if (due.has(actor.userId.toHexString())) return []

  const recipients = current.team.members.flatMap((member) => {
    const id = member.userId.toHexString()
    const person = people.get(id)

    if (!person || due.has(id) || !canShareTasks(member)) return []
    if (current.counterpart && !member.userId.equals(current.counterpart)) return []
    const label = safeLabel(person, true)

    return label ? [{ id, ...label, joinedAt: member.joinedAt.toISOString() }] : []
  })

  return disambiguateLabels(recipients).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  )
}

async function activePeople(ids: ObjectId[]) {
  const people = await users()
    .find(
      { _id: { $in: ids }, deletedAt: { $exists: false } },
      { projection: { name: 1, username: 1 } },
    )
    .toArray()

  return new Map(people.map((u) => [u._id.toHexString(), u]))
}

async function present(rows: SharedTask[], actor: Actor, confirmSession: () => Promise<unknown>) {
  const people = await activePeople(rows.flatMap((row) => [row.sender.userId, row.assignee.userId]))

  await confirmSession()
  const { binding, team } = await taskAccess(actor)
  const current = await sharedTasks()
    .find({ ...visible(actor, binding), _id: { $in: rows.map((row) => row._id) } })
    .sort({ updatedAt: -1, _id: -1 })
    .limit(teamLimit)
    .toArray()
  const ids = current.flatMap((row) => [row.sender.userId, row.assignee.userId])
  const due = await sharedTasksDueAccounts(ids)
  const accessible = current.filter(
    (row) =>
      (!row.question || questionBindingsCurrent(row, team)) &&
      [row.sender.userId, row.assignee.userId].every((id) => {
        const hex = id.toHexString()

        return people.has(hex) && !due.has(hex)
      }),
  )
  const labelIds = new Set(
    accessible
      .flatMap((row) => [row.sender.userId, row.assignee.userId])
      .map((id) => id.toHexString()),
  )
  const active = new Set(
    team.members.filter(canShareTasks).map(({ userId }) => userId.toHexString()),
  )
  const candidates = [...labelIds].flatMap((id) => {
    const person = people.get(id)
    const label = person && safeLabel(person, active.has(id))

    return label ? [{ id, ...label }] : []
  })
  const labels = new Map(disambiguateLabels(candidates).map(({ id, name }) => [id, name]))

  return accessible.map((row) => {
    const side = sideOf(row, actor)

    return {
      id: row._id.toHexString(),
      side: relation(side),
      sender: labels.get(row.sender.userId.toHexString()) ?? null,
      assignee: labels.get(row.assignee.userId.toHexString()) ?? null,
      title: row.title,
      description: row.description,
      status: row.status,
      revision: row.revision,
      updatedAt: row.updatedAt.toISOString(),
      unseen: row[side].seenVersion < row.revision,
      history: row.history,
      ...(row.question
        ? {
            question: { field: row.question.field, answer: row.question.answer ?? null },
          }
        : {}),
    }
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
