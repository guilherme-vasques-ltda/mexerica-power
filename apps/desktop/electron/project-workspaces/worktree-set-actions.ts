// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { assertRemovable, worktreeAction } from './worktree-actions.ts'
import { sessionLocks } from './worktree-locks.ts'
import { requireWorkspaceSet } from './worktree-sets.ts'
import { setRootPath } from './paths.ts'
import { removeEmptyDirectory } from './worktree-cleanup.ts'
import { emptyStatus, removalFingerprint } from './worktree-status.ts'

import type { Registry, WorktreeRecord, WorkspaceSetRecord, WorktreeStatus } from './registry.ts'
import type { Worktrees } from './worktrees.ts'

/** A set action that stopped: `names` are the folders already removed, empty when nothing was. */
export class SetActionStopped extends Error {
  readonly names: string[]

  constructor(message: string, names: string[], cause: unknown) {
    super(message, { cause })
    this.names = names
  }
}

export type SetAction = 'complete' | 'discard'
export type SetMemberStatus = { record: WorktreeRecord; status: WorktreeStatus }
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

// A missing checkout is confirmed with its branch distance filled in by the action itself.
const confirmable = (status: WorktreeStatus) =>
  JSON.stringify(status.missing ? { ...status, ahead: null } : status)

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
): Promise<boolean> {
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
): Promise<boolean> {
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
  // Pin each member's files before the one confirmation, as single actions do.
  const fingerprints = await Promise.all(
    statuses.map(async ({ record, status }) =>
      status.missing ? null : removalFingerprint(record.worktreeRoot),
    ),
  )

  if (!(await authorize(statuses))) return false
  const finished: string[] = []
  const names: string[] = []
  const stop = (record: WorktreeRecord, cause: unknown) =>
    new SetActionStopped(
      `Workspace set ${action} stopped at project ${record.projectId}; finished: ${finished.length ? finished.join(', ') : 'none'}`,
      [...names],
      cause,
    )
  const held = statuses.reduceRight<() => Promise<void>>(
    (next, { record }) =>
      () =>
        maintain(store.get(record.id), undefined, next),
    async () => {
      // Every member passed its turn, queue and process checks. Before any removal, prove all of
      // them are still the confirmed ones, still bound the same way and able to be removed.
      for (const [index, { record, status }] of statuses.entries()) {
        const pinned = fingerprints[index]

        try {
          const current = store.get(record.id)

          if (
            current.sessionId !== record.sessionId ||
            current.runtimeId !== record.runtimeId ||
            current.state !== record.state
          )
            throw new Error('Worktree changed during confirmation')
          const now = await store.readStatus(current)

          if (
            confirmable(now) !== confirmable(status) ||
            (pinned !== null && (await removalFingerprint(record.worktreeRoot)) !== pinned)
          )
            throw new Error('Worktree changed during confirmation')
          await assertRemovable(store, current, now)
        } catch (error) {
          throw stop(record, error)
        }
      }
      for (const [index, { record, status }] of statuses.entries()) {
        const confirmed = confirmable(status)
        const pinned = fingerprints[index]

        try {
          const done = await worktreeAction(
            store,
            record.id,
            action,
            async (current) =>
              confirmable(current) === confirmed &&
              (pinned === null || (await removalFingerprint(record.worktreeRoot)) === pinned),
            guard,
            (_record, _target, run) => run(),
            true,
          )

          if (!done) throw new Error('Worktree changed during confirmation')
        } catch (error) {
          throw stop(record, error)
        }
        finished.push(record.projectId)
        names.push(path.basename(record.sourceRoot))
      }
    },
  )

  await held()
  guard()
  markClosed(store, setId)
  await removeEmptyDirectory(setRootPath(store.directory, set.id))

  return true
}
