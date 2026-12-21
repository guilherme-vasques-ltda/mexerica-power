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

  if (needsMoreRepos(project, selection, multi)) return null
  if (repos && selection.mode === 'worktree') {
    if (!current()) return null
    const set = await workspaceRequest('project-workspaces:create-set', teamId, {
      ...reservation,
      repos,
      branchSlug: selection.branchSlug,
    })

    return current() ? { sessionId: reservation.sessionId, workspacePath: set.root } : null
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

  if (current()) return result
  await workspaceRequest('project-workspaces:release', teamId, {
    id: result.id,
    sessionId: reservation.sessionId,
  })

  return null
}
