// The history and the trash of a project's deliverables (MEP-1307), apart from Hono. Whoever may
// change a deliverable may bring back one of its versions, restore it from the trash or delete it
// for good; whoever sees the project sees its versions and its trash.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity/teams'

import { deliverableVersions } from './history'
import { canChangeDeliverable } from './access'
import {
  changed,
  forbidden,
  full,
  notFound,
  roomFor,
  seen,
  updateDeliverable,
  view,
  writable,
} from './service'

import type { ProjectActor } from '../service'
import type { DeliverableVersionSummary } from './history'
import type { DeliverableDeps } from './service'

const versionView = (row: DeliverableVersionSummary) => ({
  revision: row.revision,
  ...(config.mexericaDeliverableApprovals && row.approval ? { approval: row.approval } : {}),
  kind: row.kind,
  title: row.title,
  folder: row.folder,
  status: row.status,
  link: row.link,
  author: row.author,
  createdAt: row.createdAt.toISOString(),
})

// An approval belongs to a saved revision. Re-approval gets a fresh id, so a stale
// revoke or package can never act on a later decision about the same text.
export async function decideApproval(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  revision: number,
  expectedApproval: string | null,
) {
  if (!config.mexericaDeliverableApprovals) throw notFound()
  await writable(deps, actor, projectId, id)
  const result = await deliverableVersions().updateOne(
    {
      teamId: actor.teamId,
      projectId,
      deliverableId: id,
      revision,
      link: null,
      ...(expectedApproval
        ? { 'approval.id': expectedApproval }
        : { approval: { $exists: false } }),
    },
    expectedApproval
      ? { $unset: { approval: '' } }
      : {
          $set: {
            approval: { id: randomUUID(), userId: actor.userId, at: deps.now().toISOString() },
          },
        },
  )

  if (!result.modifiedCount) throw changed()
}

export async function approvedVersions(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
) {
  if (!config.mexericaDeliverableApprovals) throw notFound()
  await seen(deps, actor, projectId)
  const active = await deps.store.list(actor.teamId, projectId, {})
  const rows = await deliverableVersions()
    .find(
      {
        teamId: actor.teamId,
        projectId,
        deliverableId: { $in: active.map((row) => row._id) },
        link: null,
        approval: { $exists: true },
      },
      { projection: { content: 0 } },
    )
    .sort({ folder: 1, title: 1, deliverableId: 1, revision: 1 })
    .toArray()
  const stillActive = new Set(
    (await deps.store.list(actor.teamId, projectId, {})).map((row) => row._id),
  )

  await recheckReadAccess(deps, actor, projectId)

  return rows
    .filter((row) => stillActive.has(row.deliverableId))
    .map((row) => ({ ...versionView(row), deliverableId: row.deliverableId }))
}

async function recheckReadAccess(deps: DeliverableDeps, actor: ProjectActor, projectId: string) {
  // Both project sharing and team membership may change after the request starts.
  await seen(deps, actor, projectId)
  if (!(await getTeamMembership(actor.userId, actor.teamId))) throw forbidden()
}

async function readable(deps: DeliverableDeps, actor: ProjectActor, projectId: string, id: string) {
  const project = await seen(deps, actor, projectId)
  const doc = await deps.store.get(actor.teamId, projectId, id)

  if (!doc) throw notFound()

  return { project, doc }
}

export async function listDeliverableVersions(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
) {
  await readable(deps, actor, projectId, id)

  return (await deps.store.versions(actor.teamId, projectId, id)).map(versionView)
}

export async function readDeliverableVersion(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  revision: number,
) {
  await readable(deps, actor, projectId, id)
  const row = await deps.store.version(actor.teamId, projectId, id, revision)

  if (!row) throw notFound()
  await recheckReadAccess(deps, actor, projectId)

  return { ...versionView(row), content: row.content }
}

/** Brings an older version's title and text back as a new save; the history keeps every step. */
export async function restoreDeliverableVersion(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  revision: number,
  expectedRevision: number,
) {
  await writable(deps, actor, projectId, id)
  const row = await deps.store.version(actor.teamId, projectId, id, revision)

  if (!row) throw notFound()

  return updateDeliverable(deps, actor, projectId, id, {
    expectedRevision,
    title: row.title,
    content: row.content,
  })
}

export async function listTrash(deps: DeliverableDeps, actor: ProjectActor, projectId: string) {
  const project = await seen(deps, actor, projectId)
  const rows = await deps.store.listTrash(actor.teamId, projectId)

  return rows.map((row) => ({
    ...view(row, canChangeDeliverable(project, row, actor.userId, actor.role)),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    deletedBy: row.deletedBy ?? null,
    purgeAfter: row.purgeAfter?.toISOString() ?? null,
  }))
}

async function trashed(deps: DeliverableDeps, actor: ProjectActor, projectId: string, id: string) {
  const project = await seen(deps, actor, projectId)
  const doc = await deps.store.getTrashed(actor.teamId, projectId, id)

  if (!doc) throw notFound()
  if (!canChangeDeliverable(project, doc, actor.userId, actor.role)) throw forbidden()
}

export async function restoreFromTrash(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
) {
  await trashed(deps, actor, projectId, id)
  await roomFor(deps, actor, projectId)
  const restored = await deps.store.restore(actor.teamId, projectId, id)

  if (!restored) throw changed()

  return full(restored, true)
}

export async function purgeFromTrash(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
) {
  await trashed(deps, actor, projectId, id)
  if (!(await deps.store.purge(actor.teamId, projectId, id))) throw changed()
}
