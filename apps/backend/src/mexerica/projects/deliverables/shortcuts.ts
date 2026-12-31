// A person's own shortcuts to deliverables (MEP-2645): the ids and nothing else. What a shortcut
// shows is read from the deliverable each time, after the project says the person sees it; one
// they cannot open, for whatever reason, answers only that it is unavailable.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { canSeeProject } from '../access'

import { canChangeDeliverable } from './access'
import { readDeliverable, view } from './service'
import { deliverables } from './store'

import type { ProjectDoc } from '../schema'
import type { ProjectActor } from '../service'
import type { DeliverableDeps } from './service'
import type { DeliverableSummary } from './store'

export type DeliverableShortcutDoc = {
  _id: string
  teamId: string
  userId: string
  projectId: string
  deliverableId: string
  createdAt: Date
}

/** How many shortcuts a person keeps in one team. */
export const SHORTCUT_LIMIT = 200

export const deliverableShortcuts = () =>
  db().collection<DeliverableShortcutDoc>('mexerica_deliverable_shortcuts')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= deliverableShortcuts()
    .createIndex(
      { teamId: 1, userId: 1, projectId: 1, deliverableId: 1 },
      { name: 'mexerica_deliverable_shortcuts_one', unique: true },
    )
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The person's shortcut to a deliverable they can read; asking again answers the same one. */
export async function addShortcut(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
) {
  await readDeliverable(deps, actor, projectId, deliverableId)
  await ready()
  const key = { teamId: actor.teamId, userId: actor.userId, projectId, deliverableId }
  const found = await deliverableShortcuts().findOne(key)

  if (found) return found._id
  const owned = { teamId: actor.teamId, userId: actor.userId }

  if ((await deliverableShortcuts().countDocuments(owned)) >= SHORTCUT_LIMIT)
    throw new AppError(
      409,
      'deliverable_shortcuts_full',
      `You can keep up to ${String(SHORTCUT_LIMIT)} shortcuts in a team`,
    )
  const _id = randomUUID()

  try {
    await deliverableShortcuts().insertOne({ _id, ...key, createdAt: deps.now() })

    return _id
  } catch (error) {
    const other = isDuplicate(error) ? await deliverableShortcuts().findOne(key) : null

    if (!other) throw error

    return other._id
  }
}

/** Removes the person's own shortcut; the deliverable and any copy stay as they are. */
export async function removeShortcut(actor: ProjectActor, id: string) {
  await deliverableShortcuts().deleteOne({ _id: id, teamId: actor.teamId, userId: actor.userId })
}

export async function listShortcuts(deps: DeliverableDeps, actor: ProjectActor) {
  const rows = await deliverableShortcuts()
    .find({ teamId: actor.teamId, userId: actor.userId })
    .sort({ createdAt: -1, _id: 1 })
    .limit(SHORTCUT_LIMIT)
    .toArray()
  const ids = [...new Set(rows.map((row) => row.projectId))]
  const projects = new Map<string, ProjectDoc>()

  for (const project of await Promise.all(ids.map((id) => deps.projects.get(actor.teamId, id))))
    if (project && canSeeProject(project, actor.userId)) projects.set(project._id, project)
  const readable = rows.filter((row) => projects.has(row.projectId))
  const found = await targets(actor.teamId, readable)

  return rows.map((row) => {
    const project = projects.get(row.projectId)
    const doc = found.get(row.deliverableId)

    if (!project || doc?.projectId !== row.projectId) return { id: row._id, available: false }

    return {
      id: row._id,
      available: true,
      project: { id: project._id, name: project.name },
      item: view(doc, canChangeDeliverable(project, doc, actor.userId, actor.role)),
    }
  })
}

async function targets(teamId: string, rows: DeliverableShortcutDoc[]) {
  if (!rows.length) return new Map<string, DeliverableSummary>()
  const docs: DeliverableSummary[] = await deliverables()
    .find(
      { _id: { $in: rows.map((row) => row.deliverableId) }, teamId, deletedAt: { $exists: false } },
      { projection: { content: 0 } },
    )
    .toArray()

  return new Map(docs.map((doc) => [doc._id, doc]))
}
