// What leaves with a project or with someone's sight of it: its notes, its place in the area and the
// folder states of each computer (MEP-1314).
import { keepAreaOfViewers, removeProjectArea } from './area'
import { keepFoldersOfViewers, removeProjectFolders } from './folders'
import { removeProjectNotes } from './notes'

import type { ProjectDoc } from './schema'

export async function keepProjectDataOfViewers(project: ProjectDoc) {
  await keepAreaOfViewers(project)
  await keepFoldersOfViewers(project)
}

export async function removeProjectData(teamId: string, projectId: string) {
  await removeProjectNotes(teamId, projectId)
  await removeProjectArea(teamId, projectId)
  await removeProjectFolders(teamId, projectId)
}
