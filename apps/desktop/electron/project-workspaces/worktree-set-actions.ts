// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { removalFolderName } from '../../shared/mexerica/workspace-set-removal.ts'
import { worktreeAction } from './worktree-actions.ts'
import { sessionLocks } from './worktree-locks.ts'
import { requireWorkspaceSet } from './worktree-sets.ts'
import { setRootPath } from './paths.ts'
import { inspectMissingCheckout, removeEmptyDirectory } from './worktree-cleanup.ts'
import { commitOf } from './git.ts'
import { emptyStatus, removalFingerprint } from './worktree-status.ts'

import type {
  Registry,
  StoredWorktree,
  WorktreeRecord,
  WorkspaceSetRecord,
  WorktreeStatus,
} from './registry.ts'
import type { Worktrees } from './worktrees.ts'
import type { WorkspaceSetRemoval } from '../../shared/mexerica/workspace-set-removal.ts'

export type SetAction = 'complete' | 'discard'
export type SetMemberStatus = { record: StoredWorktree; status: WorktreeStatus }
export type SetStatusMember = { id: string; status: WorktreeStatus; closed: boolean }
export type WorkspaceSetStatus = {
  set: WorkspaceSetRecord
  members: SetStatusMember[]
}
export type SetActionAuthorize = (statuses: SetMemberStatus[]) => Promise<boolean>
export type SetActionMaintain = <T>(
  record: WorktreeRecord,
  target: string | undefined,
  run: () => Promise<T>,
) => Promise<T>

async function openMembers(store: Worktrees, registry: Registry, set: WorkspaceSetRecord) {
  const members: SetMemberStatus[] = []

  for (const member of set.members) {
    const record = registry.worktrees.find((entry) => entry.id === member.id)

    if (record && record.state !== 'closed')
      members.push({ record, status: await store.readStatus(record) })
  }

  return members
}

function assertCompleteable(statuses: SetMemberStatus[]) {
  for (const { record, status } of statuses) {
    if (status.missing)
      throw new Error(`Workspace set member ${record.projectId} is missing its checkout`)
    if (status.dirty) throw new Error(`Workspace set member ${record.projectId} has local changes`)
    if (status.operation)
      throw new Error(`Workspace set member ${record.projectId} has a Git operation in progress`)
    if (status.locked) throw new Error(`Workspace set member ${record.projectId} is locked`)
    if (status.branch !== record.branch)
      throw new Error(`Workspace set member ${record.projectId} is on another branch`)
    if (status.ahead !== 0)
      throw new Error(`Workspace set member ${record.projectId} has unmerged commits`)
  }
}

async function removalState(store: Worktrees, { record, status }: SetMemberStatus) {
  if (status.missing) return inspectMissingCheckout(store, record)
  if (status.locked || status.operation || !status.head || status.branch !== record.branch)
    throw new Error('Worktree is locked or has an unexpected branch or Git operation')
  await store.checked(record)

  return {
    base: await commitOf(record.worktreeRoot, `refs/heads/${record.baseBranch}`),
    files: await removalFingerprint(record.worktreeRoot),
  }
}

function maintainMembers<T>(
  members: SetMemberStatus[],
  maintain: SetActionMaintain,
  run: () => Promise<T>,
): Promise<T> {
  const [first, ...rest] = members

  return first
    ? maintain(first.record, undefined, () => maintainMembers(rest, maintain, run))
    : run()
}

function markClosed(store: Worktrees, setId: string) {
  store.registry.update((data) => {
    const set = (data.sets ?? []).find((entry) => entry.id === setId)

    if (!set) return
    const allClosed = set.members.every((id) => {
      const record = data.worktrees.find((entry) => entry.id === id)

      return !record || record.state === 'closed'
    })

    if (allClosed) set.closedAt = Date.now()
  })
}

export async function workspaceSetStatus(
  store: Worktrees,
  setId: string,
): Promise<WorkspaceSetStatus> {
  const registry = store.registry.read()
  const set = requireWorkspaceSet(registry, setId)
  const members: SetStatusMember[] = []

  for (const member of set.members) {
    const record = registry.worktrees.find((entry) => entry.id === member.id)

    if (!record || record.state === 'closed')
      members.push({ id: member.id, status: emptyStatus(member.id), closed: true })
    else members.push({ id: member.id, status: await store.readStatus(record), closed: false })
  }

  return { set, members }
}

export async function workspaceSetAction(
  store: Worktrees,
  setId: string,
  action: SetAction,
  authorize: SetActionAuthorize,
  guard: () => void,
  maintain: SetActionMaintain,
): Promise<WorkspaceSetRemoval> {
  return sessionLocks.run(`${store.directory}\0set\0${setId}`, () =>
    runSetAction(store, setId, action, authorize, guard, maintain),
  )
}

async function runSetAction(
  store: Worktrees,
  setId: string,
  action: SetAction,
  authorize: SetActionAuthorize,
  guard: () => void,
  maintain: SetActionMaintain,
): Promise<WorkspaceSetRemoval> {
  if (action !== 'complete' && action !== 'discard') throw new Error('Invalid workspace set action')
  const registry = store.registry.read()
  const set = requireWorkspaceSet(registry, setId)
  const statuses = await openMembers(store, registry, set)

  if (statuses.length === 0) {
    if (set.closedAt !== undefined) return false
    guard()
    markClosed(store, setId)
    await removeEmptyDirectory(setRootPath(store.directory, set.id))

    return true
  }
  if (action === 'complete') assertCompleteable(statuses)
  const pinned = await Promise.all(statuses.map((member) => removalState(store, member)))

  if (!(await authorize(statuses))) return false

  async function verifyMember(index: number, status: WorktreeStatus) {
    const original = statuses[index]
    const record = store.get(original.record.id)

    if (
      JSON.stringify(record) !== JSON.stringify(original.record) ||
      JSON.stringify(status) !== JSON.stringify(original.status) ||
      JSON.stringify(await removalState(store, { record, status })) !==
        JSON.stringify(pinned[index])
    )
      throw new Error(`Worktree changed during confirmation at project ${record.projectId}`)
  }

  const partial = await maintainMembers(statuses, maintain, async () => {
    for (const [index, { record }] of statuses.entries())
      await verifyMember(index, await store.readStatus(record))
    guard()

    const removedFolders: string[] = []

    for (const [index, { record, status }] of statuses.entries()) {
      try {
        await worktreeAction(
          store,
          record.id,
          action,
          async (current) => {
            // Single-copy actions add the former branch distance for a missing checkout.
            await verifyMember(
              index,
              status.missing ? { ...current, ahead: status.ahead } : current,
            )

            return true
          },
          guard,
          (_record, _target, run) => run(),
          true,
        )
      } catch (error) {
        if (!removedFolders.length) throw error

        return { removedFolders, stoppedAt: removalFolderName(record) }
      }
      removedFolders.push(removalFolderName(record))
    }
  })

  if (partial) return partial

  markClosed(store, setId)
  await removeEmptyDirectory(setRootPath(store.directory, set.id))

  return true
}
