// The project's own Bot and its rules (MEP-1974), asked of the server through main.
import { parseProjectBot } from '../../../shared/mexerica/project-home.ts'

import { project, ProjectError, request } from './client.ts'

import type { ProjectBot, ProjectRule } from '../../../shared/mexerica/project-home.ts'
import type { ServerProject } from './contract.ts'

/** The project's own Bot, made the first time and the same one ever after. */
export async function openProjectBot(
  teamId: string,
  projectId: string,
  locale: string,
): Promise<ProjectBot> {
  const bot = parseProjectBot(await request(teamId, { kind: 'openBot', projectId, locale }))

  if (!bot) throw new ProjectError('Unexpected project Bot', 0)

  return bot
}

/** Makes the project's folder in the Drive of who sees it, or answers the one already there. */
export const makeDriveFolder = async (teamId: string, projectId: string) =>
  project(await request(teamId, { kind: 'makeDriveFolder', projectId }))

export const saveProjectRules = async (
  teamId: string,
  saved: Pick<ServerProject, 'id' | 'revision'>,
  rules: ProjectRule[],
) =>
  project(
    await request(teamId, {
      kind: 'saveRules',
      projectId: saved.id,
      expectedRevision: saved.revision,
      rules,
    }),
  )
