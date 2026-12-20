import { request } from './client.ts'
import { parseComputers, parseThisComputer } from '../../../shared/mexerica/project-folders.ts'

import type { ServerProject } from './contract.ts'
import type { ThisComputer } from '../../../shared/mexerica/project-folders.ts'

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
