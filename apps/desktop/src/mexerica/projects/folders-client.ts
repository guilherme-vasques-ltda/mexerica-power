import { parseCloneStates } from '../../../shared/mexerica/project-clone.ts'
import { parseComputers, parseThisComputer } from '../../../shared/mexerica/project-folders.ts'

import { request } from './client.ts'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone.ts'
import type { ThisComputer } from '../../../shared/mexerica/project-folders.ts'
import type { ServerProject } from './contract.ts'

const local = (project: ServerProject) => ({
  projectId: project.id,
  folder: project.folder,
  repos: project.repos.map((repo) => repo.fullName),
})

async function computer(value: Promise<unknown>): Promise<ThisComputer> {
  const parsed = parseThisComputer(await value)

  if (!parsed) throw new Error('Unexpected folder answer')

  return parsed
}

/** The person's other computers, as they last told the server: states only, never paths. */
export const loadComputers = async (teamId: string, projectId: string) =>
  parseComputers(await request(teamId, { kind: 'folders', projectId }))

/** This computer: where the project is here and how each repository stands. */
export const loadThisComputer = (teamId: string, project: ServerProject) =>
  computer(request(teamId, { kind: 'thisComputer', ...local(project) }))

/** Opens the native folder picker on this computer; cancelling keeps the folder as it was. */
export const chooseProjectFolder = (teamId: string, project: ServerProject) =>
  computer(request(teamId, { kind: 'chooseFolder', ...local(project) }))

/** Goes back to the default folder under the home. */
export const useDefaultFolder = (teamId: string, project: ServerProject) =>
  computer(request(teamId, { kind: 'defaultFolder', ...local(project) }))

/** Forgets a computer the person no longer uses for the project. */
export async function forgetComputer(teamId: string, projectId: string, device: string) {
  await request(teamId, { kind: 'forgetComputer', projectId, device })
}

/** The background clones of the project on this computer. */
export const loadClones = async (teamId: string, projectId: string): Promise<RepoCloneState[]> =>
  parseCloneStates(await request(teamId, { kind: 'clones', projectId }))

/** Starts cloning a repository of the project into its folder here. */
export async function cloneRepository(
  teamId: string,
  project: ServerProject,
  fullName: string,
  repos = project.repos.map((repo) => repo.fullName),
) {
  await request(teamId, { kind: 'cloneRepo', ...local(project), repos, fullName })
}

/** Stops a clone that is still running on this computer. */
export async function cancelRepositoryClone(teamId: string, projectId: string, fullName: string) {
  await request(teamId, { kind: 'cancelClone', projectId, fullName })
}
