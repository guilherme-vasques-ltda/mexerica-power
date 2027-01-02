import { verifyPackageRequirements } from '../bot-packages/package-readiness.ts'

import { readMultiRepoEnabled } from './multi-repo-preference.ts'
import { prepareCommand } from './prepare-command.ts'
import { workspaceRequest } from './projectWorkspaceClient.ts'
import { needsMoreRepos, setRepos } from './repo-selection.ts'

import type { ProjectWorkspace, WorkspaceSelection, WorktreeRecord } from './contract.ts'

type Workspace = Pick<WorktreeRecord, 'sessionId' | 'workspacePath'>
export type PreparedWorkspace = Workspace & {
  releaseUnused?: (keepFirst: boolean) => Promise<void>
  alternative?: Workspace & { prompt: string }
  originalProject?: { projectId?: string; groupId?: string }
}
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
  const packageSource = selection.packageSource
  const verifyPackage = async () => {
    if (!packageSource) return
    if (!current()) throw new Error('Workspace preparation changed')
    await verifyPackageRequirements(teamId, packageSource)
    if (!current()) throw new Error('Workspace preparation changed')
  }

  if (repos && selection.mode === 'worktree') {
    if (selection.prepare || selection.alternative !== undefined)
      throw new Error('Select one repository')
    await verifyPackage()
    const set = await workspaceRequest('project-workspaces:create-set', teamId, {
      ...reservation,
      repos,
      branchSlug: selection.branchSlug,
    })

    if (!current()) return null
    await verifyPackage()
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

  const created: WorktreeRecord[] = []
  const release = async (keepFirst = false) => {
    await Promise.allSettled(
      created.slice(keepFirst ? 1 : 0).map((copy) =>
        workspaceRequest('project-workspaces:release', teamId, {
          id: copy.id,
          sessionId: copy.sessionId!,
        }),
      ),
    )
  }
  const reserve = async (sessionId: string, suffix: string) => {
    const copy =
      selection.mode === 'worktree'
        ? await workspaceRequest('project-workspaces:create', teamId, {
            ...reservation,
            sessionId,
            branchSlug: selection.branchSlug.slice(0, 48 - suffix.length) + suffix,
          })
        : await workspaceRequest('project-workspaces:attach', teamId, {
            ...reservation,
            id: selection.worktreeId,
          })

    if (
      copy.sessionId !== sessionId ||
      copy.runtimeId !== reservation.runtimeId ||
      copy.projectKey !== project.projectKey ||
      (selection.mode === 'existing' && copy.id !== selection.worktreeId)
    )
      throw new Error('Unexpected workspace binding')
    created.push(copy)
    if (copy.state !== 'ready' || !copy.workspacePath?.trim())
      throw new Error('Unexpected workspace binding')

    return copy
  }

  try {
    const prompt = selection.mode === 'worktree' ? selection.alternative?.trim() : undefined

    if (prompt === '') throw new Error('Missing alternative')
    await verifyPackage()
    const first = await reserve(reservation.sessionId, prompt ? '-a' : '')
    const other = prompt && current() ? await reserve(crypto.randomUUID(), '-b') : null

    if (
      other &&
      (!first.baseCommit ||
        other.baseCommit !== first.baseCommit ||
        other.repositoryId !== first.repositoryId ||
        other.sourceRoot !== first.sourceRoot ||
        other.id === first.id ||
        other.workspacePath === first.workspacePath)
    )
      throw new Error('The original changed between copies')
    if (selection.mode === 'worktree' && selection.prepare)
      for (const copy of created) {
        await verifyPackage()
        await prepareCommand(teamId, copy, selection.prepare, current)
        await verifyPackage()
      }
    else await verifyPackage()
    if (!current() || (prompt && !other)) {
      await release()

      return null
    }
    if (other && prompt)
      return {
        ...first,
        releaseUnused: release,
        alternative: { workspacePath: other.workspacePath, sessionId: other.sessionId, prompt },
      }

    return first
  } catch (error) {
    await release()
    throw error
  }
}
