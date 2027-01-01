import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { entries, indexes, terms } from '@/mexerica/notebooks/store'

import { canEditProject, canSeeProject } from './access'
import { subjectKey } from './decision'
import { NOTE_LIMITS, noteTarget, projectNoteHash } from './notes'
import { mongoProjectStore, projects } from './store'
import { markWikiDueQuietly } from './wiki/mark'

import type { Decision, DecisionSnapshot } from './decision'
import type { ProjectDoc } from './schema'
import type { ProjectActor } from './service'
import type { NotebookEntry } from '@/mexerica/notebooks/store'

export type DecisionActor = Pick<ProjectActor, 'teamId' | 'userId'>

export function unavailableDecision(): never {
  throw new AppError(404, 'project_not_found', 'Project or decision unavailable')
}

export async function decisionAccess(actor: DecisionActor, projectId: string, write = false) {
  const [membership, project] = await Promise.all([
    getTeamMembership(actor.userId, actor.teamId),
    mongoProjectStore.get(actor.teamId, projectId),
  ])

  if (!membership || !project || !canSeeProject(project, actor.userId)) return unavailableDecision()
  const canEdit = canEditProject(project, actor.userId, membership.role)

  if (write && !canEdit)
    throw new AppError(403, 'forbidden', 'Only project editors may confirm decisions')

  return { project, canEdit }
}

export function decisionScope(teamId: string, projectId: string) {
  return {
    teamId,
    projectId,
    target: noteTarget(projectId),
    audience: 'project' as const,
    kind: 'decision' as const,
    forgottenAt: null,
    purged: { $ne: true },
    sealed: { $exists: false },
  }
}

export function decisionAudience(project: ProjectDoc) {
  return {
    visibility: project.visibility,
    members: [
      ...new Set([
        project.createdBy,
        ...(project.visibility === 'members' ? project.memberIds : []),
      ]),
    ].sort((a, b) => a.localeCompare(b)),
  }
}

export function snapshot(row: NotebookEntry): DecisionSnapshot {
  return {
    version: row.version,
    text: row.text,
    ...(row.decision ? { decision: row.decision } : {}),
    ...(row.decisionReason ? { reason: row.decisionReason } : {}),
    authorId: row.editorId ?? row.authorId,
    changedAt: row.updatedAt,
    ...(row.restoredFrom ? { restoredFrom: row.restoredFrom } : {}),
  }
}

export async function currentDecision(scope: DecisionActor, projectId: string, decisionId: string) {
  const row = await entries().findOne(
    { ...decisionScope(scope.teamId, projectId), _id: decisionId },
    { projection: { decisionHistory: 0, hybridVector: 0 } },
  )

  return row
}

export async function decisionView(
  actor: DecisionActor,
  projectId: string,
  decisionId: string,
  history = false,
) {
  await decisionAccess(actor, projectId)
  const row = await entries().findOne(
    { ...decisionScope(actor.teamId, projectId), _id: decisionId },
    { projection: { hybridVector: 0, ...(history ? {} : { decisionHistory: 0 }) } },
  )

  if (!row) return unavailableDecision()
  const { project, canEdit } = await decisionAccess(actor, projectId)

  return {
    project: { id: project._id, name: project.name, audience: decisionAudience(project) },
    id: row._id,
    current: snapshot(row),
    canEdit,
    ...(history ? { history: (row.decisionHistory ?? []).toReversed() } : {}),
  }
}

export async function listDecisions(actor: DecisionActor, projectId: string) {
  await decisionAccess(actor, projectId)
  const rows = await entries()
    .find(decisionScope(actor.teamId, projectId), {
      projection: { decisionHistory: 0, hybridVector: 0 },
    })
    .sort({ updatedAt: -1 })
    .limit(NOTE_LIMITS.perKind)
    .toArray()

  await decisionAccess(actor, projectId)

  return rows.map((row) => ({ id: row._id, current: snapshot(row) }))
}

type Save = {
  actor: DecisionActor
  project: ProjectDoc
  before: NotebookEntry | null
  decision: Decision
  reason: string
  text: string
  restoreVersion?: number
  writes: () => boolean
}

export async function saveDecision(input: Save) {
  const { actor, project, before, decision, reason, text, restoreVersion } = input
  const scope = decisionScope(actor.teamId, project._id)
  const subject = subjectKey(decision.subject)
  let saved: NotebookEntry | null = null

  await indexes()
  try {
    await withTransaction(async (session) => {
      saved = null
      // Lock alongside edits to the audience and serialize quota checks for new decisions.
      const locked = await projects().updateOne(
        { teamId: actor.teamId, _id: project._id, revision: project.revision },
        { $inc: { decisionWriteSerial: 1 } },
        { session },
      )

      if (!locked.matchedCount) return
      if (!input.writes()) return unavailableDecision()
      await decisionAccess(actor, project._id, true)
      const now = new Date()
      const hash = projectNoteHash(project._id, text)
      const fields = {
        text,
        words: terms(text),
        updatedAt: now,
        editorId: actor.userId,
        decision,
        decisionReason: reason,
        decisionSubject: subject,
      }

      if (before) {
        saved = await entries().findOneAndUpdate(
          { ...scope, _id: before._id, version: before.version },
          {
            $set: { ...fields, ...(restoreVersion ? { restoredFrom: restoreVersion } : {}) },
            $inc: { version: 1 },
            $push: { decisionHistory: snapshot(before) },
            $addToSet: { hashes: hash },
            $unset: { hybridVector: '', ...(restoreVersion ? {} : { restoredFrom: '' }) },
          },
          { session, returnDocument: 'after', projection: { decisionHistory: 0 } },
        )
      } else {
        const count = await entries().countDocuments(scope, { session })

        if (count >= NOTE_LIMITS.perKind)
          throw new AppError(
            409,
            'project_notes_full',
            'This project has reached its decision limit',
          )
        const row: NotebookEntry = {
          ...fields,
          _id: randomUUID(),
          teamId: actor.teamId,
          target: noteTarget(project._id),
          projectId: project._id,
          audience: 'project',
          kind: 'decision',
          hashes: [hash],
          authorId: actor.userId,
          origin: 'human',
          readers: [],
          invited: [],
          publicEpoch: 0,
          version: 1,
          createdAt: now,
          expiresAt: null,
          forgottenAt: null,
        }

        await entries().insertOne(row, { session })
        saved = row
      }
      await decisionAccess(actor, project._id, true)
      if (!input.writes()) return unavailableDecision()
    })
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 11000)) throw error
  }
  await decisionAccess(actor, project._id, true)
  if (saved) await markWikiDueQuietly(actor.teamId, project._id, 'decision')

  return saved as NotebookEntry | null
}
