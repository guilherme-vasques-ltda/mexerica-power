// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { commitOf, inspectGit, mutateGit, registeredWorktrees, repository } from './git.ts'
import { folderIdentity } from './paths.ts'
import { inspectMissingCheckout } from './worktree-cleanup.ts'
import { checkoutStatus, gitOperation, removalFingerprint } from './worktree-status.ts'

import type {
  WorktreeRecord,
  WorktreeStatus,
} from '../../src/mexerica/project-workspaces/contract.ts'
import type { StoredWorktree } from './registry.ts'
import type { Worktrees } from './worktrees.ts'

const knownActions = [
  'rebase',
  'continue',
  'abort',
  'merge',
  'close',
  'complete',
  'discard',
  'delete-branch',
]

/** What every removal needs from a checkout, shared with the multi-repository copy's pre-flight. */
export function assertNoGitOperation(
  status: WorktreeStatus,
  record: WorktreeRecord,
): asserts status is WorktreeStatus & { head: string } {
  if (status.operation || status.branch !== record.branch || !status.head)
    throw new Error('Unexpected branch or Git operation in progress')
}

export async function assertRemovable(
  store: Worktrees,
  record: StoredWorktree,
  status: WorktreeStatus,
) {
  if (status.missing) {
    await inspectMissingCheckout(store, record)

    return
  }
  await store.checked(record)
  if (status.locked) throw new Error('Worktree is missing or locked')
  assertNoGitOperation(status, record)
}

async function deleteIntegratedBranch(
  store: Worktrees,
  record: WorktreeRecord,
  confirm: (status: WorktreeStatus, record: WorktreeRecord) => Promise<boolean>,
  guard: () => void,
) {
  if (record.state !== 'closed' || !record.branch.startsWith('mep/'))
    throw new Error('Worktree must be removed before its branch')
  const project = await store.project(record.projectId)
  const root = project.git?.root

  if (!root || project.git?.repositoryId !== record.repositoryId)
    throw new Error('Repository changed')
  const branch = `refs/heads/${record.branch}`
  const head = await commitOf(root, branch)
  const baseRef = `refs/heads/${record.baseBranch}`
  const base = await commitOf(root, baseRef)

  if (
    !head ||
    !base ||
    (await inspectGit(root, 'rev-list', '--count', `${base}..${head}`)).trim() !== '0'
  )
    throw new Error('Worktree branch is not integrated')
  if (!(await confirm(await store.readStatus(store.get(record.id)), record))) return false
  if (
    base !== (await commitOf(root, baseRef)) ||
    (await registeredWorktrees(root)).some((entry) => entry.branch === record.branch)
  )
    throw new Error('Worktree branch changed')
  await mutateGit(root, ['update-ref', '-d', branch, head], guard)

  return true
}

export async function worktreeAction(
  store: Worktrees,
  id: string,
  action:
    'rebase' | 'continue' | 'abort' | 'merge' | 'close' | 'complete' | 'discard' | 'delete-branch',
  authorize: (status: WorktreeStatus, record: WorktreeRecord, target?: string) => Promise<boolean>,
  guard: () => void,
  maintain: <T>(
    record: WorktreeRecord,
    target: string | undefined,
    run: () => Promise<T>,
  ) => Promise<T>,
  setWide = false,
) {
  if (typeof action !== 'string' || !knownActions.includes(action))
    throw new Error('Invalid worktree action')
  const initial = store.get(id)

  return store.serialize(initial.repositoryId, async () => {
    const record = store.get(id)
    const inOpenSet = (store.registry.read().sets ?? []).some(
      (set) => !set.closedAt && set.members.includes(record.id),
    )

    if (inOpenSet && action === 'close')
      throw new Error('Workspace set members cannot be detached individually')
    if (inOpenSet && !setWide && (action === 'complete' || action === 'discard'))
      throw new Error('Workspace set members cannot be finished or discarded individually')
    if (action === 'delete-branch') return deleteIntegratedBranch(store, record, authorize, guard)
    const status = await store.readStatus(record)
    const source = record.worktreeRoot
    const checked = status.missing ? null : await store.checked(record)
    const base = checked && (await commitOf(source, `refs/heads/${record.baseBranch}`))
    const destination =
      action === 'merge' && checked
        ? (await registeredWorktrees(source)).find(
            (entry) => entry.branch === record.baseBranch && !entry.locked,
          )
        : undefined
    const removing = action === 'discard' || action === 'complete'
    const missing = removing && status.missing ? await inspectMissingCheckout(store, record) : null
    const fingerprint = removing && !status.missing ? await removalFingerprint(source) : null
    const destinationIdentity = destination && (await folderIdentity(destination.root))

    if (
      !(await authorize(
        missing ? { ...status, ahead: missing.ahead } : status,
        record,
        destination?.root,
      ))
    )
      return false

    return maintain(record, destination?.root, async () => {
      const now = await store.readStatus(record)

      if (JSON.stringify(status) !== JSON.stringify(now))
        throw new Error('Worktree changed during confirmation')
      const bound = store.get(id)

      if (
        bound.sessionId !== record.sessionId ||
        bound.runtimeId !== record.runtimeId ||
        bound.state !== record.state
      )
        throw new Error('Worktree changed during confirmation')
      guard()
      if (action === 'close') {
        if (now.operation) throw new Error('Finish the Git operation first')
        store.patch(id, { sessionId: null })

        return true
      }
      if (missing) {
        const current = await inspectMissingCheckout(store, record)

        if (JSON.stringify(current) !== JSON.stringify(missing))
          throw new Error('Worktree changed during confirmation')
        if (action === 'complete' && current.ahead !== 0)
          throw new Error('Worktree still has unmerged commits')
        if (current.registered)
          await mutateGit(current.root, ['worktree', 'remove', '--', source], guard)
        store.patch(id, { state: 'closed', sessionId: null })

        return true
      }
      if (!checked || now.missing || now.locked) throw new Error('Worktree is missing or locked')
      if (action === 'abort' || action === 'continue') {
        if (now.operation !== 'rebase' || (action === 'continue' && now.conflicts.length))
          throw new Error('No rebase can be continued or aborted')
        store.invalidateStatus(id)
        await mutateGit(source, ['rebase', `--${action}`], guard)

        return true
      }
      assertNoGitOperation(now, record)
      if (now.dirty && action !== 'discard') throw new Error('Worktree has local changes')
      if (base !== (await commitOf(source, `refs/heads/${record.baseBranch}`)))
        throw new Error('Base branch changed during confirmation')
      store.invalidateStatus(id)
      if (action === 'rebase') {
        if (!base) throw new Error('Base branch is unavailable')
        try {
          await mutateGit(source, ['rebase', '--no-autostash', '--no-update-refs', base], guard)
        } catch (error) {
          if ((await gitOperation(source)) !== 'rebase') throw error
        }
      } else if (action === 'merge') {
        if (!destination || destination.root === source || !base)
          throw new Error('Base checkout is unavailable')
        const physical = await folderIdentity(destination.root)

        if (physical.identity !== destinationIdentity?.identity)
          throw new Error('Base checkout identity changed')
        const dest = await repository(physical.path)
        const destStatus = await checkoutStatus(destination.root, id)

        if (
          dest?.repositoryId !== record.repositoryId ||
          destStatus.branch !== record.baseBranch ||
          destStatus.head !== base ||
          destStatus.dirty ||
          destStatus.operation
        )
          throw new Error('Base checkout changed or has local changes')
        await mutateGit(
          destination.root,
          [
            'merge',
            '--ff-only',
            '--no-verify-signatures',
            '--no-autostash',
            '--no-overwrite-ignore',
            now.head,
          ],
          guard,
        )
        if ((await commitOf(destination.root, 'HEAD')) !== now.head) {
          const ahead = await inspectGit(
            source,
            'rev-list',
            '--count',
            `refs/heads/${record.baseBranch}..HEAD`,
          )

          if (ahead.trim() !== '0') throw new Error('Merge could not be verified')
        }
      } else if (action === 'discard' || action === 'complete') {
        if (action === 'complete' && (now.ahead !== 0 || !base))
          throw new Error('Worktree still has unmerged commits')
        await store.checked(record)
        if (fingerprint && fingerprint !== (await removalFingerprint(source)))
          throw new Error('Local files changed during confirmation')
        const force = now.dirty || now.ignored > 0 ? ['--force'] : []

        await mutateGit(
          checked.project.git!.root,
          ['worktree', 'remove', ...force, '--', source],
          guard,
        )
        store.patch(id, { state: 'closed', sessionId: null })
      } else throw new Error('Invalid worktree action')

      return true
    })
  })
}
