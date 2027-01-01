// What the deliverable routes do (MEP-1296), apart from Hono. The project decides who sees and
// writes; a project the person cannot see is a 404, never a hint that it or its rows exist.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { canSeeProject } from '../access'

import { canChangeDeliverable, canCreateDeliverable } from './access'
import { DELIVERABLE_LIMITS, linkFits } from './schema'

import type { QuoteWriter } from '@/mexerica/item-jobs/quote-origin'

import type { ProjectActor } from '../service'
import type { ProjectStore } from '../store'
import type {
  CreateDeliverable,
  DeliverableDoc,
  DeliverableSource,
  ListDeliverables,
  UpdateDeliverable,
} from './schema'
import type { DeliverableStore, DeliverableSummary } from './store'

export type DeliverableDeps = { projects: ProjectStore; store: DeliverableStore; now: () => Date }

/** The Bot and conversation a deliverable came from, when a Bot wrote it for the actor. */
export type DeliverableBot = { botId: string; sessionId: string }

export const sourceOf = (actor: ProjectActor, bot?: DeliverableBot): DeliverableSource =>
  bot ? { by: 'bot', userId: actor.userId, ...bot } : { by: 'person', userId: actor.userId }

const projectNotFound = () => new AppError(404, 'project_not_found', 'Project not found')

export const notFound = () => new AppError(404, 'deliverable_not_found', 'Deliverable not found')
export const forbidden = () => new AppError(403, 'forbidden', 'Not allowed in this project')
export const changed = () =>
  new AppError(409, 'deliverable_changed', 'The deliverable changed elsewhere; refresh and retry')
const badLink = () => new AppError(400, 'validation_error', 'Only a file has a link')

export async function seen(deps: DeliverableDeps, actor: ProjectActor, projectId: string) {
  const project = await deps.projects.get(actor.teamId, projectId)

  if (!project || !canSeeProject(project, actor.userId)) throw projectNotFound()

  return project
}

export function view(doc: DeliverableSummary, canManage: boolean) {
  return {
    id: doc._id,
    projectId: doc.projectId,
    folder: doc.folder,
    kind: doc.kind,
    title: doc.title,
    status: doc.status,
    link: doc.link,
    source: doc.source,
    revision: doc.revision,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    textChangedAt: (doc.textChangedAt ?? doc.updatedAt).toISOString(),
    canManage,
  }
}

export const full = (doc: DeliverableDoc, canManage: boolean) => ({
  ...view(doc, canManage),
  content: doc.content,
})

export async function listDeliverables(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  filter: ListDeliverables = {},
) {
  const project = await seen(deps, actor, projectId)
  const rows = await deps.store.list(actor.teamId, projectId, filter)

  return rows.map((row) => view(row, canChangeDeliverable(project, row, actor.userId, actor.role)))
}

export async function readDeliverable(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
) {
  const project = await seen(deps, actor, projectId)
  const doc = await deps.store.get(actor.teamId, projectId, id)

  if (!doc) throw notFound()

  return full(doc, canChangeDeliverable(project, doc, actor.userId, actor.role))
}

export async function createDeliverable(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  input: CreateDeliverable,
  bot?: DeliverableBot,
  quote?: QuoteWriter,
) {
  const project = await seen(deps, actor, projectId)

  if (!canCreateDeliverable(project, actor.userId, actor.role)) throw forbidden()
  await roomFor(deps, actor, projectId)
  const source = sourceOf(actor, bot)
  const now = deps.now()
  const doc: DeliverableDoc = {
    _id: randomUUID(),
    teamId: actor.teamId,
    projectId,
    folder: input.folder,
    kind: input.kind,
    title: input.title,
    status: input.status,
    content: input.content,
    link: input.link ?? null,
    source,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    textChangedAt: now,
  }

  const inserted = await deps.store.insert(doc, quote)

  if (inserted === false)
    throw new AppError(409, 'quote_not_confirmed', 'The quote could not be linked to this order')

  return full(doc, true)
}

/** A project keeps up to its limit of deliverables, not counting the trash. */
export async function roomFor(deps: DeliverableDeps, actor: ProjectActor, projectId: string) {
  if ((await deps.store.count(actor.teamId, projectId)) >= DELIVERABLE_LIMITS.perProject)
    throw new AppError(
      409,
      'project_deliverables_full',
      `A project keeps up to ${String(DELIVERABLE_LIMITS.perProject)} deliverables`,
    )
}

export async function writable(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
) {
  const project = await seen(deps, actor, projectId)
  const doc = await deps.store.get(actor.teamId, projectId, id)

  if (!doc) throw notFound()
  if (!canChangeDeliverable(project, doc, actor.userId, actor.role)) throw forbidden()

  return doc
}

export async function updateDeliverable(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  input: UpdateDeliverable,
  bot?: DeliverableBot,
) {
  const before = await writable(deps, actor, projectId, id)
  const { expectedRevision, ...changes } = input

  if (
    !linkFits({
      kind: changes.kind ?? before.kind,
      link: changes.link === undefined ? before.link : changes.link,
    })
  )
    throw badLink()
  if (before.revision !== expectedRevision) throw changed()
  const now = deps.now()
  const textChanged = (['title', 'content', 'link'] as const).some(
    (key) => changes[key] !== undefined && changes[key] !== before[key],
  )
  const saved = await deps.store.update(
    actor.teamId,
    projectId,
    id,
    expectedRevision,
    { ...changes, textChangedAt: textChanged ? now : (before.textChangedAt ?? before.updatedAt) },
    now,
    sourceOf(actor, bot),
  )

  if (!saved) throw changed()

  return full(saved, true)
}

export async function deleteDeliverable(
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  expectedRevision: number,
) {
  await writable(deps, actor, projectId, id)
  if (
    !(await deps.store.trash(
      actor.teamId,
      projectId,
      id,
      expectedRevision,
      actor.userId,
      deps.now(),
    ))
  )
    throw changed()
}
