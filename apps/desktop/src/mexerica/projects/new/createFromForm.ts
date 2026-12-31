import { createProject } from '../client'
import { applyStart } from '../start/applyStart'

import type { ProjectDraft } from '../contract'
import type { StartChoice } from '../start/StartFromScratch'
import type { ProjectKind } from './KindCards'

/** Creates the project the form holds. A simple one sends no repository and starts none. */
export async function createFromForm(
  teamId: string,
  draft: ProjectDraft,
  kind: ProjectKind,
  start: StartChoice,
) {
  const code = kind === 'code'
  const saved = await createProject(teamId, code ? draft : { ...draft, repos: [] })

  if (!code || !start.enabled) return { saved }

  return applyStart(teamId, saved, {
    repoName: start.repoName,
    ...(start.createGithub && start.owner
      ? { github: { owner: start.owner, isPublic: start.isPublic } }
      : {}),
  })
}
