import type { ProjectWorkspace, WorkspaceSelection } from './contract.ts'

export type ProjectRepository = { name: string; branch: string }
type NewCopy = Extract<WorkspaceSelection, { mode: 'worktree' }>

/** With three repositories or fewer all start checked; above that the person picks. */
export function defaultRepos(repositories: ProjectRepository[]): string[] {
  return repositories.length <= 3 ? repositories.map((repo) => repo.name) : []
}

export function newCopySelection(repositories: ProjectRepository[], multi: boolean): NewCopy {
  if (!multi || repositories.length < 2) return { mode: 'worktree', branchSlug: 'task' }

  return { mode: 'worktree', branchSlug: 'task', repos: defaultRepos(repositories) }
}

export function toggleRepo(selection: NewCopy, name: string, checked: boolean): NewCopy {
  const rest = (selection.repos ?? []).filter((repo) => repo !== name)

  return { ...selection, repos: checked ? [...rest, name] : rest }
}

/** The repositories for a multi-repository copy, or undefined for the single-copy flow. */
export function setRepos(selection: WorkspaceSelection, multi: boolean): string[] | undefined {
  if (!multi || selection.mode !== 'worktree' || (selection.repos?.length ?? 0) < 2)
    return undefined

  return selection.repos
}

/** A folder that is not a repository, offered the checklist, needs two checked repositories. */
export function needsMoreRepos(
  project: Pick<ProjectWorkspace, 'baseBranch'>,
  selection: WorkspaceSelection | undefined,
  multi: boolean,
): boolean {
  return (
    selection?.mode === 'worktree' &&
    Boolean(selection.repos) &&
    !project.baseBranch &&
    !setRepos(selection, multi)
  )
}
