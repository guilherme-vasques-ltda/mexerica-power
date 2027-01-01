import { parseCloneStates } from '../../../shared/mexerica/project-clone.ts'
import { parseComputers, parseThisComputer } from '../../../shared/mexerica/project-folders.ts'
import { parseFound } from '../../../shared/mexerica/project-found.ts'
import {
  parseLocalRepos,
  parsePublishResult,
  parseStartResult,
} from '../../../shared/mexerica/project-start.ts'

import { ProjectError, request } from './client.ts'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone.ts'
import type { ThisComputer } from '../../../shared/mexerica/project-folders.ts'
import type {
  LocalRepo,
  PublishResult,
  StartResult,
} from '../../../shared/mexerica/project-start.ts'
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

/** Points a repository to a folder picked on this computer; giving up changes nothing. */
export const locateRepository = (teamId: string, projectId: string, fullName: string) =>
  computer(request(teamId, { kind: 'locateRepo', projectId, fullName }))

/** Stops using the picked folder; it stays on the computer, with its files. */
export const unlinkRepository = (teamId: string, projectId: string, fullName: string) =>
  computer(request(teamId, { kind: 'unlinkRepo', projectId, fullName }))

/** Looks for the folders of the project's repositories among those the app already knows. */
export const findFolders = async (teamId: string, projectId: string) =>
  parseFound(await request(teamId, { kind: 'findFolders', projectId }))

/** Links the one the person chose of several; false when it is not there any more. */
export const chooseFound = async (
  teamId: string,
  projectId: string,
  fullName: string,
  path: string,
) => (await request(teamId, { kind: 'useFound', projectId, fullName, path })) === true

/** None of the folders found: it is not asked again. */
export async function declineFound(teamId: string, projectId: string, fullName: string) {
  await request(teamId, { kind: 'declineFound', projectId, fullName })
}

/** The background clones of the project on this computer. */
export const loadClones = async (teamId: string, projectId: string): Promise<RepoCloneState[]> =>
  parseCloneStates(await request(teamId, { kind: 'clones', projectId }))

/** Starts cloning a repository of the project into its folder here. */
export async function cloneRepository(teamId: string, projectId: string, fullName: string) {
  await request(teamId, { kind: 'cloneRepo', projectId, fullName })
}

/** Stops a clone that is still running on this computer. */
export async function cancelRepositoryClone(teamId: string, projectId: string, fullName: string) {
  await request(teamId, { kind: 'cancelClone', projectId, fullName })
}

/** The Git folders inside the project folder here that are not on GitHub yet. */
export const loadLocalRepos = async (
  teamId: string,
  project: ServerProject,
): Promise<LocalRepo[]> =>
  parseLocalRepos(await request(teamId, { kind: 'localRepos', projectId: project.id }))

/** Starts the project folder here, and its private GitHub repository when asked. */
export async function startFromScratch(
  teamId: string,
  project: ServerProject,
  input: {
    repoName: string
    github?: { owner: string; isPublic: boolean }
  },
): Promise<StartResult> {
  const value = await request(teamId, {
    kind: 'startFromScratch',
    projectId: project.id,
    repoName: input.repoName,
    ...(input.github ? { github: input.github } : {}),
  })
  const parsed = parseStartResult(value)

  if (!parsed) throw new ProjectError('Unexpected start answer', 0)

  return parsed
}

/** Publishes one local Git folder as a new GitHub repository of the project. */
export async function publishLocal(
  teamId: string,
  project: ServerProject,
  name: string,
  owner: string,
  isPublic: boolean,
): Promise<PublishResult> {
  const value = await request(teamId, {
    kind: 'publishLocal',
    projectId: project.id,
    name,
    owner,
    isPublic,
  })
  const parsed = parsePublishResult(value)

  if (!parsed) throw new ProjectError('Unexpected publish answer', 0)

  return parsed
}
