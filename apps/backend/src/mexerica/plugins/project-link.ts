// A person's coding connection shown inside one of their Mexerica projects (MEP-620): only for a
// service that can show a whole project, and only into a project the person sees.
import { config } from '@/config'

import { canSeeProject } from '../projects/access'
import { forgetConnectionPlacements } from '../projects/area'
import { mongoProjectStore } from '../projects/store'

import { viewsProjects } from './adapter'
import { invalid, missing } from './contract'
import { allowed } from './service'

import type { Scope } from './contract'
import type { Services } from './service'

export async function linkProject(
  deps: Services,
  scope: Scope,
  id: string,
  projectId: string | null,
) {
  if (!config.projectsArea) throw missing()
  const connection = (await allowed(deps, scope)).find((item) => item.id === id)

  if (!connection) throw missing()
  if (!viewsProjects(deps.adapters[connection.target.provider])) throw invalid()
  if (projectId) {
    const project = await mongoProjectStore.get(scope.teamId, projectId)

    if (!project || !canSeeProject(project, scope.userId)) throw missing()
  }
  await deps.store.linkProject(scope, id, projectId)
  // Its conversations leave the groups of the project it showed in before.
  if (connection.mexericaProjectId && connection.mexericaProjectId !== projectId)
    await forgetConnectionPlacements(scope, id)
}
