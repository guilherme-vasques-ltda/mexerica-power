// A project's notebook (MEP-501): notes and decisions every person who sees the project reads.
// They live beside the Bot and channel notebooks in `mexerica_notebook_entries`, under the target
// `project:<id>`, and who reads them follows the project's visibility at the moment of reading.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { redactSecrets } from '@/lib/secrets/scan'
import { digest } from '@/mexerica/memory-control/settings'
import { searchHybrid } from '@/mexerica/memory-hybrid/search'
import { entries, indexes, normalize, terms } from '@/mexerica/notebooks/store'

import { canEditProject, canSeeProject } from './access'

import type { ProjectActor } from './service'
import type { ProjectStore } from './store'
import type { NotebookEntry } from '@/mexerica/notebooks/store'
import type { Filter, UpdateFilter } from 'mongodb'

/** The limits the Desktop's project memory already had. */
export const NOTE_LIMITS = { note: 800, decision: 500, perKind: 24 } as const

export const noteSchema = z
  .object({ kind: z.enum(['note', 'decision']), text: z.string().trim().min(1) })
  .strict()
  .refine((input) => input.text.length <= NOTE_LIMITS[input.kind], 'Too long')

export type NoteInput = z.infer<typeof noteSchema>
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

async function checked(input: NoteInput) {
  if ((await redactSecrets(input.text)).matches.length)
    throw new AppError(400, 'invalid_request', 'Remove credentials from the project note')

  return { kind: input.kind, text: input.text, words: terms(input.text) }
}

function view(actor: ProjectActor, canEdit: boolean, row: NotebookEntry) {
  return {
    id: row._id,
    kind: row.kind as NoteInput['kind'],
    text: row.text,
    version: row.version,
    authorId: row.authorId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    forgottenAt: row.forgottenAt?.toISOString() ?? null,
    canManage: canEdit || row.authorId === actor.userId,
    ...(row.decision ? { structured: true } : {}),
  }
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
  const found = await searchHybrid<NotebookEntry>({
    collection: entries(),
    scope: () => Promise.resolve(filter),
    viewer: JSON.stringify([actor.teamId, actor.userId]),
    limit: NOTE_LIMITS.perKind * 2,
    query: state === 'active' ? query : '',
    fields: { text: 1 },
    text: (row) => row.text,
    lexical: (where) =>
      entries()
        .find(
          { ...where, ...(query.trim() ? { words: { $all: terms(query) } } : {}) },
          { projection: { hybridVector: 0, decisionHistory: 0 } },
        )
        .sort({ updatedAt: -1 })
        .limit(NOTE_LIMITS.perKind * 2)
        .toArray(),
  })

  return found.map((row) => view(actor, canEdit, row))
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
) {
  const project = await seen(store, actor, projectId)

  writer(actor)
  await indexes()
  await full(actor, projectId, input.kind)
  const now = new Date()
  const row: NotebookEntry = {
    _id: randomUUID(),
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
  }

  try {
    await entries().insertOne(row)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) conflict()
    throw error
  }

  return view(actor, canEditProject(project, actor.userId, actor.role), row)
}

export type NoteChange = NoteInput | 'forget' | 'purge'

export async function changeNote(
  store: ProjectStore,
  actor: ProjectActor,
  projectId: string,
  id: string,
  version: number,
  action: NoteChange,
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
  if (before.version !== version) conflict()
  const cas = { ...filter, version }

  if (action === 'purge') {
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
    update = {
      $set: { ...(await checked(action)), ...meta },
      $addToSet: { hashes: projectNoteHash(projectId, action.text) },
      $unset: { hybridVector: '' },
    }
  }
  let row: NotebookEntry | null

  try {
    row = await entries().findOneAndUpdate(
      cas,
      { ...update, $inc: { version: 1 } },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return conflict()
    throw error
  }
  if (!row) return conflict()

  return action === 'forget' ? { ok: true } : { item: view(actor, canEdit, row) }
}

/** A deleted project takes its notebook with it. */
export async function removeProjectNotes(teamId: string, projectId: string) {
  await entries().deleteMany({ teamId, target: noteTarget(projectId) })
}
