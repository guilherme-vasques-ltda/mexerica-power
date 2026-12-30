import { entries } from '../../notebooks/store'
import { canSeeProject } from '../../projects/access'
import { changeNote, createNote, noteTarget } from '../../projects/notes'
import { mongoProjectStore, projects } from '../../projects/store'
import { councilChanged, councilNotFound } from '../council/policy'

import type { Change, Journal } from './policy'
import type { ProjectActor } from '../../projects/service'
import type { CouncilScope } from '../council/types'
import type { ClientSession } from 'mongodb'

export async function destinations(scope: CouncilScope) {
  const rows = await mongoProjectStore.list(scope.teamId)

  return rows
    .filter((row) => canSeeProject(row, scope.userId))
    .map(({ _id: id, name, revision }) => ({ id, name, revision }))
}

// A changed audience or project name requires a fresh preview. Read access alone never
// grants write access to the notebook. Its regular writer and secret checks still apply.
export async function checkedProject(scope: CouncilScope, projectId: string, revision?: number) {
  const project = await mongoProjectStore.get(scope.teamId, projectId)

  if (!project || !canSeeProject(project, scope.userId)) throw councilNotFound()
  if (revision !== undefined && project.revision !== revision) throw councilChanged()

  return project
}

export async function published(scope: CouncilScope, publication: Journal['publication']) {
  if (!publication) return
  const { projectId, noteId, decisionAt } = publication
  const project = await mongoProjectStore.get(scope.teamId, projectId)

  if (!project || !canSeeProject(project, scope.userId)) return null
  const note = await entries().findOne({
    _id: noteId,
    teamId: scope.teamId,
    target: noteTarget(projectId),
    audience: 'project',
    kind: 'decision',
    forgottenAt: null,
    purged: { $ne: true },
  })

  if (!note) return null

  // A project can promote an existing note to a decision with its own editing rules.
  const managedByProject = 'decision' in note && Boolean(note.decision)

  return { projectId, text: note.text, version: note.version, decisionAt, managedByProject }
}

export async function publish(
  actor: ProjectActor,
  journal: Journal,
  change: Change<'publish'>,
  session: ClientSession,
) {
  const { projectId, text, revision, noteVersion } = change
  const project = await checkedProject(actor, projectId, revision)
  const protectedProject = await projects().updateOne(
    { _id: projectId, teamId: actor.teamId, revision: project.revision },
    { $inc: { decisionWrites: 1 } },
    { session },
  )

  if (!protectedProject.matchedCount) throw councilChanged()
  const input = { kind: 'decision' as const, text }
  const existing = journal.publication
  let noteId: string

  if (existing) {
    if (existing.projectId !== projectId || !noteVersion) throw councilChanged()
    const current = await published(actor, existing)

    if (!current || current.managedByProject || current.version !== noteVersion)
      throw councilChanged()
    await changeNote(
      mongoProjectStore,
      actor,
      projectId,
      existing.noteId,
      noteVersion,
      input,
      session,
    )
    noteId = existing.noteId
  } else {
    if (noteVersion !== undefined) throw councilChanged()
    const item = await createNote(mongoProjectStore, actor, projectId, input, session)

    noteId = item.id
  }

  return { projectId, noteId, decisionAt: journal.history[0]!.recordedAt }
}
