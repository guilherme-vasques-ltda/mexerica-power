import { createProject } from '../client'
import { makeDriveFolder } from '../home-client'
import { applyStart } from '../start/applyStart'

import type { ProjectDraft } from '../contract'
import type { StartOutcome } from '../start/applyStart'
import type { StartChoice } from '../start/StartFromScratch'
import type { ProjectKind } from './KindCards'

export type CreateOutcome = StartOutcome & { folderFailed?: boolean }

/**
 * Creates the project the form holds, with its folder in Drive. A simple one sends no repository and
 * starts none; a folder that could not be made never takes the project with it.
 */
export async function createFromForm(
  teamId: string,
  draft: ProjectDraft,
  kind: ProjectKind,
  start: StartChoice,
  withFolder: boolean,
): Promise<CreateOutcome> {
  const code = kind === 'code'
  const created = await createProject(teamId, code ? draft : { ...draft, repos: [] })
  const made = withFolder ? await makeDriveFolder(teamId, created.id).catch(() => null) : created
  const saved = made ?? created
  const folderFailed = made === null

  if (!code || !start.enabled) return { saved, folderFailed }
  const outcome = await applyStart(teamId, saved, {
    repoName: start.repoName,
    ...(start.createGithub && start.owner
      ? { github: { owner: start.owner, isPublic: start.isPublic } }
      : {}),
  })

  return { ...outcome, folderFailed }
}
