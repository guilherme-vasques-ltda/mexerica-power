import { listProjects, ProjectError, updateProject } from './client.ts'
import { usedWithBots } from './repo-entry.ts'

import type { ProjectDraft, ProjectRepo, ServerProject } from './contract.ts'

/** What the form starts from: the project as it was read, or an empty one. */
export function draftOf(project?: ServerProject): ProjectDraft {
  return {
    name: project?.name ?? '',
    repos: project?.repos ?? [],
    instructions: project?.instructions ?? '',
    visibility: project?.visibility ?? 'team',
    memberIds: project?.memberIds ?? [],
  }
}

/** The draft's repositories, plus those a save on the same page linked after it was opened. */
export function withNewRepos(
  draft: ProjectRepo[],
  opened: ProjectRepo[],
  saved: ProjectRepo[],
): ProjectRepo[] {
  const known = new Set([...draft, ...opened].map((repo) => repo.fullName.toLowerCase()))

  return [...draft, ...saved.filter((repo) => !known.has(repo.fullName.toLowerCase()))]
}

/** Whether the server's project already is what this draft asks for, in every field it sends. */
export function holdsDraft(saved: ServerProject, draft: ProjectDraft): boolean {
  const shape = (item: ProjectDraft) =>
    JSON.stringify([
      item.name.trim(),
      item.repos.map((repo) => [repo.fullName, repo.branch, usedWithBots(repo)]),
      item.instructions,
      item.visibility,
      item.visibility === 'members' ? item.memberIds.toSorted((a, b) => a.localeCompare(b)) : [],
      draft.category === undefined ? null : (item.category ?? null),
      draft.driveFolder === undefined ? null : (item.driveFolder ?? null),
    ])

  return shape(saved) === shape(draft)
}

/**
 * Saves over the revision that was read. A save that landed while its answer was lost is refused
 * when sent again: it counts as saved when the server already holds exactly what was sent.
 */
export async function saveProject(
  teamId: string,
  id: string,
  revision: number,
  draft: ProjectDraft,
): Promise<ServerProject> {
  try {
    return await updateProject(teamId, id, revision, draft)
  } catch (error) {
    if (!(error instanceof ProjectError) || error.status !== 409) throw error
    const listed = await listProjects(teamId).catch(() => [])
    const now = listed.find((project) => project.id === id)

    if (now && holdsDraft(now, draft)) return now
    throw error
  }
}
