import { updateProject } from '../client'
import { startFromScratch } from '../folders-client'

import type { StartResult } from '../../../../shared/mexerica/project-start'
import type { ServerProject } from '../contract'

export type StartOutcome = {
  saved: ServerProject
  start?: StartResult
  startError?: unknown
}

export async function applyStart(
  teamId: string,
  saved: ServerProject,
  input: { repoName: string; github?: { owner: string; isPublic: boolean } },
): Promise<StartOutcome> {
  try {
    const result = await startFromScratch(teamId, saved, { name: saved.name, ...input })
    const final = result.fullName
      ? await updateProject(teamId, saved.id, saved.revision, {
          name: saved.name,
          repos: [...saved.repos, { fullName: result.fullName, branch: result.branch }],
          instructions: saved.instructions,
          visibility: saved.visibility,
          memberIds: saved.memberIds,
        })
      : saved

    return { saved: final, start: result }
  } catch (error) {
    return { saved, startError: error }
  }
}
