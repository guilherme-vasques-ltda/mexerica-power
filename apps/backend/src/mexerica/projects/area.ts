// Each person's own layout of a project's work (MEP-620): groups they name, and which task or Capy
// conversation sits in which. Nobody else sees it, and moving one changes nothing but this layout:
// not the conversation, not the task, not any other service. Out of every group is "Soltas".
import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { TASK_REF, canFile, isCapyRef, stillFiled } from './area-refs'
import { PROJECT_ID } from './schema'

import type { AreaOwner, OwnsThread } from './area-refs'
import type { ProjectDoc } from './schema'

export const AREA_LIMITS = { name: 80, groups: 50, placements: 2000 } as const

export type { AreaOwner } from './area-refs'

type GroupDoc = AreaOwner & {
  _id: string
  name: string
  order: number
  createdAt: Date
  updatedAt: Date
}
type PlacementDoc = AreaOwner & { _id: string; ref: string; groupId: string; updatedAt: Date }

export const projectGroups = () => db().collection<GroupDoc>('mexerica_project_groups')
export const projectPlacements = () => db().collection<PlacementDoc>('mexerica_project_placements')

const groupName = z
  .string()
  .trim()
  .min(1)
  .max(AREA_LIMITS.name)
  .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value), 'Invalid name')
const order = z.number().finite().min(-1e9).max(1e9)
const ref = z.string().refine((value) => TASK_REF.test(value) || isCapyRef(value), 'Invalid ref')

export const groupCreateSchema = z.object({ name: groupName }).strict()
export const groupPatchSchema = z
  .object({ name: groupName.optional(), order: order.optional() })
  .strict()
export const placementSchema = z
  .object({ ref, groupId: z.string().regex(PROJECT_ID).nullable() })
  .strict()

const notFound = () => new AppError(404, 'not_found', 'Not found')
const full = () => new AppError(409, 'area_limit', 'Limit reached')
const mine = ({ teamId, userId, projectId }: AreaOwner) => ({ teamId, userId, projectId })
const placementId = (owner: AreaOwner, at: string) =>
  createHash('sha256')
    .update(JSON.stringify([owner.teamId, owner.userId, owner.projectId, at]))
    .digest('hex')
const serializeGroup = (doc: GroupDoc) => ({ id: doc._id, name: doc.name, order: doc.order })

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    projectGroups().createIndex(
      { teamId: 1, userId: 1, projectId: 1, order: 1 },
      { name: 'mexerica_project_groups_owner' },
    ),
    projectPlacements().createIndex(
      { teamId: 1, userId: 1, projectId: 1, groupId: 1 },
      { name: 'mexerica_project_placements_owner' },
    ),
    projectPlacements().createIndex(
      { teamId: 1, userId: 1, ref: 1 },
      { name: 'mexerica_project_placements_ref' },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export async function readArea(owner: AreaOwner) {
  const groups = await projectGroups()
    .find(mine(owner))
    .sort({ order: 1, createdAt: 1, _id: 1 })
    .limit(AREA_LIMITS.groups * 2)
    .toArray()
  const ids = new Set(groups.map((group) => group._id))
  // A placement left by a group deleted meanwhile is "Soltas".
  const placements = await projectPlacements()
    .find(mine(owner), { projection: { ref: 1, groupId: 1 } })
    .limit(AREA_LIMITS.placements * 2)
    .toArray()

  const filed = placements.filter((placement) => ids.has(placement.groupId))
  const live = await stillFiled(
    owner,
    filed.map((placement) => placement.ref),
  )

  return {
    groups: groups.map(serializeGroup),
    placements: filed
      .filter((placement) => live.has(placement.ref))
      .map(({ ref: at, groupId }) => ({ ref: at, groupId })),
  }
}

export async function createGroup(owner: AreaOwner, name: string) {
  await ready()
  const last = await projectGroups()
    .find(mine(owner), { projection: { order: 1 } })
    .sort({ order: -1 })
    .limit(1)
    .next()
  const now = new Date()
  const doc: GroupDoc = {
    _id: randomUUID(),
    ...mine(owner),
    name,
    order: Math.floor(last?.order ?? -1) + 1,
    createdAt: now,
    updatedAt: now,
  }

  await projectGroups().insertOne(doc)
  // Counted after writing, so two at once never pass the limit; both may be refused.
  if ((await projectGroups().countDocuments(mine(owner))) > AREA_LIMITS.groups) {
    await projectGroups().deleteOne({ _id: doc._id })
    throw full()
  }

  return serializeGroup(doc)
}

export async function changeGroup(
  owner: AreaOwner,
  groupId: string,
  changes: z.infer<typeof groupPatchSchema>,
) {
  const saved = await projectGroups().findOneAndUpdate(
    { _id: groupId, ...mine(owner) },
    { $set: { ...changes, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!saved) throw notFound()

  return serializeGroup(saved)
}

/** Drops the group and its placements only: its work goes back to "Soltas". */
export async function deleteGroup(owner: AreaOwner, groupId: string) {
  const removed = await projectGroups().deleteOne({ _id: groupId, ...mine(owner) })

  if (!removed.deletedCount) throw notFound()
  await projectPlacements().deleteMany({ ...mine(owner), groupId })
}

async function groupExists(owner: AreaOwner, groupId: string) {
  return Boolean(
    await projectGroups().findOne({ _id: groupId, ...mine(owner) }, { projection: { _id: 1 } }),
  )
}

async function write(owner: AreaOwner, at: string, groupId: string) {
  await ready()
  const _id = placementId(owner, at)
  const result = await projectPlacements().updateOne(
    { _id },
    { $set: { ...mine(owner), ref: at, groupId, updatedAt: new Date() } },
    { upsert: true },
  )

  if (
    result.upsertedCount &&
    (await projectPlacements().countDocuments(mine(owner))) > AREA_LIMITS.placements
  ) {
    await projectPlacements().deleteOne({ _id })
    throw full()
  }
}

/** Files the ref in a group of the same person and project, or back in "Soltas" with null. */
export async function place(
  owner: AreaOwner,
  at: string,
  groupId: string | null,
  owns?: OwnsThread,
) {
  if (!(await canFile(owner, at, groupId === null ? undefined : owns))) throw notFound()
  if (groupId === null) {
    await projectPlacements().deleteOne({ _id: placementId(owner, at), ...mine(owner) })

    return
  }
  if (!(await groupExists(owner, groupId))) throw notFound()
  try {
    await write(owner, at, groupId)
  } catch (error) {
    // Two first placements of the same ref at once: the other one already won.
    if (error instanceof MongoServerError && error.code === 11000) return
    throw error
  }
}

/** A new task opened from a group lands in it; a group that is not theirs is ignored. */
export async function placeNewTaskInGroup(owner: AreaOwner, sessionId: string, groupId: unknown) {
  if (typeof groupId !== 'string' || !PROJECT_ID.test(groupId)) return false
  try {
    if (!(await groupExists(owner, groupId))) return false
    await write(owner, `task:${sessionId}`, groupId)

    return true
  } catch (error) {
    logEvent('warn', 'mexerica.projects.group_place_failed', {
      team_id: owner.teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    return false
  }
}

/** A Capy connection unlinked from its project takes its conversations out of every group. */
export async function forgetConnectionPlacements(
  scope: { teamId: string; userId: string },
  connectionId: string,
) {
  await projectPlacements().deleteMany({
    teamId: scope.teamId,
    userId: scope.userId,
    ref: { $regex: `^capy:${connectionId.replace(/[^a-f0-9-]/gu, '')}:` },
  })
}

/** A project that stops being seen by someone takes their layout of it. */
export async function keepAreaOfViewers(project: ProjectDoc) {
  if (project.visibility === 'team') return
  const viewers = [
    project.createdBy,
    ...(project.visibility === 'members' ? project.memberIds : []),
  ]
  const gone = { teamId: project.teamId, projectId: project._id, userId: { $nin: viewers } }

  await projectGroups().deleteMany(gone)
  await projectPlacements().deleteMany(gone)
}

/** A deleted project takes everyone's layout of it. */
export async function removeProjectArea(teamId: string, projectId: string) {
  await projectGroups().deleteMany({ teamId, projectId })
  await projectPlacements().deleteMany({ teamId, projectId })
}
