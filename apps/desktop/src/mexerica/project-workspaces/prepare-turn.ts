import { readMultiRepoEnabled } from './multi-repo-preference.ts'
import { workspaceRequest } from './projectWorkspaceClient.ts'
import { needsMoreRepos, setRepos } from './repo-selection.ts'

import type { ProjectWorkspace, WorkspaceSelection, WorktreeRecord } from './contract.ts'

export type PreparedWorkspace = Pick<WorktreeRecord, 'sessionId' | 'workspacePath'>
type Reservation = { sessionId: string; projectId: string; runtimeId: string }

// Creates or attaches the isolated copy for a first turn; null means the turn must not start.
// Sets have no release, so the intent is re-checked right before create-set; a set left by
// an intent that went stale during creation is kept, not started.
export async function prepareWorkspace(
  teamId: string,
  project: ProjectWorkspace,
  selection: Exclude<WorkspaceSelection, { mode: 'folder' }>,
  reservation: Reservation,
  current: () => boolean,
): Promise<PreparedWorkspace | null> {
  const multi = readMultiRepoEnabled()
  const repos = setRepos(selection, multi)

  if (needsMoreRepos(project, selection, multi) || !current()) return null
  const ready = (copy: WorktreeRecord) =>
    copy.state === 'ready' &&
    copy.sessionId === reservation.sessionId &&
    copy.runtimeId === reservation.runtimeId &&
    Boolean(copy.workspacePath?.trim())

  if (repos && selection.mode === 'worktree') {
    const set = await workspaceRequest('project-workspaces:create-set', teamId, {
      ...reservation,
      repos,
      branchSlug: selection.branchSlug,
    })

    if (!current()) return null
    if (
      set.closedAt !== undefined ||
      !set.root?.trim() ||
      set.sessionId !== reservation.sessionId ||
      set.runtimeId !== reservation.runtimeId ||
      set.members.length !== repos.length ||
      new Set(set.members.map((m) => m.id)).size !== repos.length ||
      !set.members.every((member) => member.setId === set.id && ready(member))
    )
      throw new Error('Incomplete workspace set')

    return { sessionId: reservation.sessionId, workspacePath: set.root }
  }
  const result =
    selection.mode === 'worktree'
      ? await workspaceRequest('project-workspaces:create', teamId, {
          ...reservation,
          branchSlug: selection.branchSlug,
        })
      : await workspaceRequest('project-workspaces:attach', teamId, {
          ...reservation,
          id: selection.worktreeId,
        })

  if (
    !ready(result) ||
    result.projectKey !== project.projectKey ||
    (selection.mode === 'existing' && result.id !== selection.worktreeId)
  )
    throw new Error('Unexpected workspace binding')
  if (current()) return result
  await workspaceRequest('project-workspaces:release', teamId, {
    id: result.id,
    sessionId: reservation.sessionId,
  })

  return null
}
