// Who may read or change a project's Wiki, checked before and after every read.
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { AppError } from '@/lib/errors'

import { canEditProject, canSeeProject } from '../access'
import { checkAccess } from '../find-notes'
import { mongoProjectStore } from '../store'

import type { SaveResult } from './save'
import type { ProjectDoc } from '../schema'
import type { ProjectActor } from '../service'
import type { ProjectStore } from '../store'

export type WikiServiceDeps = {
  projects: ProjectStore
  runtimes: typeof listOwnLocalRuntimes
  now: () => Date
}

export const wikiServiceDeps: WikiServiceDeps = {
  projects: mongoProjectStore,
  runtimes: listOwnLocalRuntimes,
  now: () => new Date(),
}

export const wikiProjectNotFound = (): never => {
  throw new AppError(404, 'project_not_found', 'Project not found')
}

/** The saved Wiki, or why it was not saved. */
export function savedOr(result: SaveResult) {
  if (result.ok) return result.doc
  if (result.reason === 'gone') return wikiProjectNotFound()
  throw new AppError(409, 'project_wiki_changed', 'The Wiki changed elsewhere; refresh and retry')
}

export async function projectFor(
  actor: ProjectActor,
  projectId: string,
  deps: WikiServiceDeps,
  edit = false,
): Promise<ProjectDoc> {
  const project = await deps.projects.get(actor.teamId, projectId)

  if (!project || !canSeeProject(project, actor.userId)) return wikiProjectNotFound()
  await checkAccess(deps.projects, actor, project)
  if (edit && !canEditProject(project, actor.userId, actor.role))
    throw new AppError(403, 'forbidden', 'Not allowed in this project')

  return project
}

/** A read is only answered while the project and the person's sight of it still hold. */
export async function stillThere(
  actor: ProjectActor,
  project: ProjectDoc,
  deps: WikiServiceDeps,
): Promise<void> {
  const live = await deps.projects.get(actor.teamId, project._id)

  if (!live || !canSeeProject(live, actor.userId)) return wikiProjectNotFound()
  await checkAccess(deps.projects, actor, project)
}
