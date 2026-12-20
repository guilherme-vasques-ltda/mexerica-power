import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { retainedSharedTasks, sharedTasks } from './collection'

import type { Binding, SharedTask } from './collection'
import type { TaskSide } from './rules'
import type { NuphosTeamDoc, NuphosUserDoc } from '@/lib/identity/shared'
import type { ClientSession, Filter } from 'mongodb'

export type Actor = { userId: ObjectId; teamId: ObjectId }
export type WritingActor = Actor & { sessionId: string }
export type Side = 'sender' | 'assignee'
export const absent = () => new AppError(404, 'not_found', 'Task not found')
export const teamLimit = 200

const activeTeam = (teamId: ObjectId) => ({ _id: teamId, deletedAt: { $exists: false as const } })
const activeUser = (userId: ObjectId) => ({ _id: userId, deletedAt: { $exists: false as const } })

export function taskAudience(actor: Actor) {
  if (!config.mexericaSharedTasks.read) throw absent()
  if (config.mexericaSharedTasks.teamMembers) return null
  const userId = actor.userId.toHexString()
  const pair = config.mexericaSharedTasks.pairs.get(actor.teamId.toHexString())

  if (!pair) throw absent()
  if (pair[0] === userId) return new ObjectId(pair[1])
  if (pair[1] === userId) return new ObjectId(pair[0])
  throw absent()
}

export function sideOf(row: SharedTask, actor: Actor): Side {
  return row.sender.userId.equals(actor.userId) ? 'sender' : 'assignee'
}

export const relation = (side: Side): TaskSide => (side === 'sender' ? 'sent' : 'received')

export const canShareTasks = (member: NuphosTeamDoc['members'][number]) =>
  !member.deletedAt && (member.role === 'ADMINISTRATOR' || member.role === 'EDITOR')

export function eligible(team: NuphosTeamDoc, userId: ObjectId) {
  return team.members.find((m) => m.userId.equals(userId) && canShareTasks(m))
}

function requireBinding(team: NuphosTeamDoc, actor: Actor) {
  const binding = eligible(team, actor.userId)

  if (!binding) throw absent()

  return binding
}

export function participant(binding: Binding, side: Side): Filter<SharedTask> {
  return {
    [`${side}.userId`]: binding.userId,
    [`${side}.joinedAt`]: binding.joinedAt,
    [`${side}.revokedAt`]: { $exists: false },
  }
}

export function taskSides(binding: Binding, counterpart: ObjectId | null) {
  return (['sender', 'assignee'] as const).map((side) => ({
    ...participant(binding, side),
    ...(counterpart
      ? { [`${side === 'sender' ? 'assignee' : 'sender'}.userId`]: counterpart }
      : {}),
  }))
}

export function visible(actor: Actor, binding: Binding): Filter<SharedTask> {
  return {
    ...retainedSharedTasks,
    teamId: actor.teamId,
    $or: taskSides(binding, taskAudience(actor)),
  }
}

export async function taskAccess(actor: Actor) {
  const counterpart = taskAudience(actor)
  const team = await teams().findOne(activeTeam(actor.teamId), {
    projection: { members: 1, name: 1 },
  })

  if (!team || !(await users().findOne(activeUser(actor.userId), { projection: { _id: 1 } })))
    throw absent()

  return { team, counterpart, binding: requireBinding(team, actor) }
}

const dueAccounts = () => db().collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
const dueFilter = (ids: ObjectId[]) => ({
  _id: { $in: ids.map((id) => id.toHexString()) },
  $expr: { $lte: ['$dueAt', '$$NOW'] },
})

export async function sharedTaskDeadlineDue(ids: ObjectId[], session?: ClientSession) {
  return Boolean(await dueAccounts().findOne(dueFilter(ids), { session, projection: { _id: 1 } }))
}

export async function sharedTasksDueAccounts(ids: ObjectId[]) {
  const rows = await dueAccounts()
    .find(dueFilter(ids), { projection: { _id: 1 } })
    .toArray()

  return new Set(rows.map(({ _id }) => _id))
}

export async function fenceTeam(actor: WritingActor, session: ClientSession) {
  const counterpart = taskAudience(actor)

  if (!config.mexericaSharedTasks.write) throw absent()
  const login = await userSessions().updateOne(
    {
      _id: new ObjectId(actor.sessionId),
      userId: actor.userId.toHexString(),
      expiresAt: { $gt: new Date() },
    },
    { $set: { sharedTaskFence: new ObjectId() } },
    { session },
  )

  if (!login.matchedCount) throw absent()
  const team = await db()
    .collection<NuphosTeamDoc & { sharedTaskFence?: ObjectId }>('teams')
    .findOneAndUpdate(
      activeTeam(actor.teamId),
      { $set: { sharedTaskFence: new ObjectId() } },
      { session, projection: { members: 1 } },
    )

  if (!team) throw absent()

  return { team, counterpart, binding: requireBinding(team, actor) }
}

export async function fenceAccounts(session: ClientSession, ids: ObjectId[]) {
  const accounts = db().collection<NuphosUserDoc & { sharedTaskFence?: ObjectId }>('users')
  const accountIds = [...ids].sort((a, b) => a.toHexString().localeCompare(b.toHexString()))

  for (const id of accountIds) {
    const result = await accounts.updateOne(
      activeUser(id),
      { $set: { sharedTaskFence: new ObjectId() } },
      { session },
    )

    if (!result.matchedCount) throw absent()
  }

  const checkDeadline = async () => {
    if (await sharedTaskDeadlineDue(accountIds, session)) throw absent()
  }

  await checkDeadline()

  return checkDeadline
}

export async function readTask(
  actor: Actor,
  binding: Binding,
  id: ObjectId,
  session?: ClientSession,
) {
  const row = await sharedTasks().findOne({ ...visible(actor, binding), _id: id }, { session })

  if (!row) throw absent()

  return row
}
