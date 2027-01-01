// A project's notebook (MEP-501): notes and decisions every person who sees the project reads.
// They live beside the Bot and channel notebooks in `mexerica_notebook_entries`, under the target
// `project:<id>`, and who reads them follows the project's visibility at the moment of reading.
import { randomUUID } from 'node:crypto'
import { MongoServerError } from 'mongodb'
import type { NoteChange, NoteInput } from './note-input'

import { projectOrigins, verifyCapture, copyId } from '../wiki-source'
import { AppError } from '@/lib/errors'
import { digest } from '@/mexerica/memory-control/settings'
import { findNotes, checkAccess, view } from './find-notes'
import { entries, indexes, normalize } from '@/mexerica/notebooks/store'

import { checkedReferences, effectiveRevision, projectReferenceFields } from './references'
import { markWikiDueQuietly } from './wiki/mark'
import { canEditProject, canSeeProject } from './access'

import type { ProjectActor } from './service'
import type { ProjectStore } from './store'
import type { NotebookEntry } from '@/mexerica/notebooks/store'
import type { ClientSession, Filter, UpdateFilter } from 'mongodb'

import { checked, NOTE_LIMITS } from './note-input'
export { NOTE_LIMITS, noteSchema } from './note-input'
export type { NoteChange, NoteInput } from './note-input'
type State = 'active' | 'forgotten'

export const noteTarget = (projectId: string) => `project:${projectId}`

const conflict = (): never => {
  throw new AppError(409, 'conflict', 'Duplicate, forgotten or changed project note')
}
const notFound = (): never => {
  throw new AppError(404, 'project_not_found', 'Project not found')
}
const forbidden = (): never => {
  throw new AppError(403, 'forbidden', 'Not allowed in this project')
}

/** The project, when the actor sees it; anything else is a 404, never a hint that it exists. */
async function seen(store: ProjectStore, actor: ProjectActor, projectId: string) {
  const project = await store.get(actor.teamId, projectId)

  if (!project || !canSeeProject(project, actor.userId)) return notFound()

  return project
}

function scope(actor: ProjectActor, projectId: string, state: State): Filter<NotebookEntry> {
  return {
    teamId: actor.teamId,
    target: noteTarget(projectId),
    audience: 'project',
    purged: { $ne: true },
    forgottenAt: state === 'forgotten' ? { $ne: null } : null,
  }
}

/** One text once per project: forgotten and purged spellings keep suppressing it. */
export function projectNoteHash(projectId: string, text: string) {
  const plain = normalize(text)
    .replace(/[\p{P}\s]+/gu, ' ')
    .trim()

  return digest(noteTarget(projectId), plain || text)
}

export async function listNotes(
  store: ProjectStore,
  actor: ProjectActor,
  projectId: string,
  query = '',
  state: State = 'active',
) {
  const project = await seen(store, actor, projectId)
  const canEdit = canEditProject(project, actor.userId, actor.role)
  const filter = {
    ...scope(actor, projectId, state),
    ...(state === 'forgotten' && !canEdit ? { authorId: actor.userId } : {}),
  }
  const found = await findNotes(actor, state === 'active' ? query : '', filter)
  const visible = new Set(found.map((row) => row._id))
  const origins = await projectOrigins(
    actor,
    project,
    state === 'active' ? found.flatMap((row) => (row.wikiOrigin ? [row.wikiOrigin] : [])) : [],
  )
  const result = found.map((row) => {
    const source = row.wikiOrigin && origins.get(row.wikiOrigin.operation)

    return {
      ...view(actor, canEdit, row),
      ...projectReferenceFields(row, visible),
      ...(source ? { source } : {}),
    }
  })

  await checkAccess(store, actor, project)

  return result
}

function writer(actor: ProjectActor) {
  if (actor.role === 'VIEWER') forbidden()
}

async function full(actor: ProjectActor, projectId: string, kind: NoteInput['kind']) {
  const count = await entries().countDocuments({ ...scope(actor, projectId, 'active'), kind })

  if (count >= NOTE_LIMITS.perKind)
    throw new AppError(
      409,
      'project_notes_full',
      `A project keeps up to ${String(NOTE_LIMITS.perKind)} of each`,
    )
}

export async function createNote(
  store: ProjectStore,
  actor: ProjectActor,
  projectId: string,
  input: NoteInput,
  session?: ClientSession,
) {
  const project = await seen(store, actor, projectId)

  writer(actor)
  await indexes()

  const now = new Date()
  const row: NotebookEntry = {
    _id: input.capture ? copyId(actor, input.capture) : randomUUID(),
    teamId: actor.teamId,
    target: noteTarget(projectId),
    projectId,
    audience: 'project',
    authorId: actor.userId,
    origin: 'human',
    readers: [],
    invited: [],
    publicEpoch: 0,
    hashes: [projectNoteHash(projectId, input.text)],
    version: 1,
    createdAt: now,
    updatedAt: now,
    expiresAt: null,
    forgottenAt: null,
    editorId: actor.userId,
    ...(await checked(input)),
    ...(await checkedReferences(input.references, scope(actor, projectId, 'active'))),
  }

  if (input.capture) {
    row.wikiOrigin = await verifyCapture(actor, input.capture, input.text, projectId)
    const prior = await entries().findOne({
      ...scope(actor, projectId, 'active'),
      _id: row._id,
      authorId: actor.userId,
    })

    if (prior) {
      if (prior.kind !== row.kind || prior.text !== row.text) return conflict()
      await checkAccess(store, actor, project)

      return view(actor, canEditProject(project, actor.userId, actor.role), prior)
    }
  }
  await full(actor, projectId, input.kind)
  await checkAccess(store, actor, project)
  try {
    await entries().insertOne(row, { session })
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) conflict()
    throw error
  }
  await markWikiDueQuietly(actor.teamId, projectId, 'decision', now)

  return view(actor, canEditProject(project, actor.userId, actor.role), row)
}

export async function changeNote(
  store: ProjectStore,
  actor: ProjectActor,
  projectId: string,
  id: string,
  version: number,
  action: NoteChange,
  session?: ClientSession,
) {
  const project = await seen(store, actor, projectId)

  writer(actor)
  const canEdit = canEditProject(project, actor.userId, actor.role)
  const filter = {
    teamId: actor.teamId,
    target: noteTarget(projectId),
    audience: 'project' as const,
    purged: { $ne: true },
    _id: id,
  }
  const before = await entries().findOne(filter)

  if (!before) return notFound()
  if (!canEdit && before.authorId !== actor.userId) forbidden()
  if (before.version !== version) {
    if (
      typeof action !== 'string' &&
      action.capture &&
      before.wikiOrigin?.operation === action.capture.stamp &&
      before.text === action.text &&
      before.kind === action.kind &&
      !before.forgottenAt
    ) {
      await verifyCapture(actor, action.capture, action.text, projectId)
      await checkAccess(store, actor, project)

      return { item: view(actor, canEdit, before) }
    }
    conflict()
  }
  const cas = { ...filter, version }

  if (action === 'purge') {
    await checkAccess(store, actor, project)
    if (!before.forgottenAt) conflict()
    // Keep only scope and the hashes that stop the same text coming back.
    const keep = { teamId: 1, target: 1, projectId: 1, audience: 1, authorId: 1, hashes: 1 }
    const changed = await entries().updateOne(cas, [
      { $project: { ...keep, purged: { $literal: true } } },
    ])

    if (!changed.modifiedCount) conflict()

    return { ok: true }
  }
  const meta = { updatedAt: new Date(), editorId: actor.userId }
  let update: UpdateFilter<NotebookEntry>

  if (action === 'forget') {
    if (before.forgottenAt) conflict()
    update = { $set: { forgottenAt: meta.updatedAt, ...meta }, $unset: { hybridVector: '' } }
  } else {
    if (before.forgottenAt || before.decision) conflict()
    if (action.kind !== before.kind) await full(actor, projectId, action.kind)
    const links = await checkedReferences(
      action.references,
      scope(actor, projectId, 'active'),
      before,
    )
    const same = action.kind === before.kind && action.text === before.text

    if (action.capture && (same || before.wikiOrigin?.operation === action.capture.stamp))
      return conflict()
    const wikiOrigin = action.capture
      ? await verifyCapture(actor, action.capture, action.text, projectId)
      : before.wikiOrigin
        ? { ...before.wikiOrigin, edited: true }
        : undefined
    const contentRevision = same ? effectiveRevision(before) : version + 1

    update = same
      ? { $set: { ...links, contentRevision, revisionRecordedAtVersion: version + 1 } }
      : {
          $set: {
            ...(await checked(action)),
            ...meta,
            ...links,
            ...(wikiOrigin ? { wikiOrigin } : {}),
            contentRevision,
          },
          $addToSet: { hashes: projectNoteHash(projectId, action.text) },
          $unset: { hybridVector: '' },
        }
  }
  const live = await checkAccess(store, actor, project)

  if (before.authorId !== actor.userId && !canEditProject(live, actor.userId, actor.role))
    forbidden()
  let row: NotebookEntry | null

  try {
    row = await entries().findOneAndUpdate(
      cas,
      { ...update, $inc: { version: 1 } },
      { returnDocument: 'after', session },
    )
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return conflict()
    throw error
  }
  if (!row) return conflict()
  await markWikiDueQuietly(actor.teamId, projectId, 'decision', meta.updatedAt)

  return action === 'forget' ? { ok: true } : { item: view(actor, canEdit, row) }
}

/** A deleted project takes its notebook with it. */
export async function removeProjectNotes(teamId: string, projectId: string) {
  await entries().deleteMany({ teamId, target: noteTarget(projectId) })
}
