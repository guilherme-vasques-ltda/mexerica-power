// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lstat, mkdir, realpath, rmdir } from 'node:fs/promises'
import path from 'node:path'

import { commitOf, inspectGit, mutateGit, registeredWorktrees } from './git.ts'
import { expectedRoot, folderIdentity, requireUuid, setRootPath } from './paths.ts'
import { missingFile } from './store.ts'
import { checkoutStatus } from './worktree-status.ts'

import type { StoredWorktree } from './registry.ts'
import type { Worktrees } from './worktrees.ts'

export async function removeEmptyDirectory(directory: string) {
  await rmdir(directory).catch(() => {})
}

/** The folders above a copy must be real directories, not links. Missing ones are allowed. */
export async function verifyStorageParents(directory: string, record: StoredWorktree) {
  const parents = record.setId
    ? [directory, path.join(directory, 'sets'), setRootPath(directory, requireUuid(record.setId))]
    : [
        directory,
        path.join(directory, 'worktrees'),
        path.join(directory, 'worktrees', record.repositoryId),
      ]

  for (const parent of parents) {
    const physical = await lstat(parent).catch((error: unknown) => {
      if (missingFile(error) && parent !== directory) return null
      throw error
    })

    if (!physical) return
    if (!physical.isDirectory() || (await realpath(parent)) !== parent)
      throw new Error('Worktree storage identity changed')
  }
}

async function registration(store: Worktrees, record: StoredWorktree) {
  const target = expectedRoot(store.directory, record)
  const project = await store.project(record.projectId)
  const git = project.git

  if (
    target !== record.worktreeRoot ||
    project.path !== record.sourceRoot ||
    project.projectKey !== record.projectKey ||
    git?.repositoryId !== record.repositoryId
  )
    throw new Error('Worktree identity changed')
  await verifyStorageParents(store.directory, record)
  const registered = (await registeredWorktrees(git.root)).find((entry) => entry.root === target)

  if (registered && (registered.locked || registered.branch !== record.branch))
    throw new Error('Worktree registration changed')

  return { root: git.root, registered, target }
}

export async function inspectMissingCheckout(store: Worktrees, record: StoredWorktree) {
  if (record.state === 'closed') throw new Error('Worktree is already closed')
  const { root, registered, target } = await registration(store, record)

  // A stale registration is removable only when the managed path really is absent.
  const exists = await lstat(target).then(
    () => true,
    (error: unknown) => {
      if (missingFile(error)) return false
      throw error
    },
  )

  if (exists) throw new Error('Worktree directory changed')

  const head = await commitOf(root, `refs/heads/${record.branch}`)
  const base = await commitOf(root, `refs/heads/${record.baseBranch}`)
  const ahead =
    base && head
      ? Number((await inspectGit(root, 'rev-list', '--count', `${base}..${head}`)).trim())
      : null

  return { root, registered, head, base, ahead }
}

export async function rollbackCheckout(
  store: Worktrees,
  record: StoredWorktree,
  identity?: string,
  gitStarted = false,
) {
  const { root, target, registered } = await registration(store, record)
  const physical = await folderIdentity(target).catch((error: unknown) => {
    if (missingFile(error)) return null
    throw error
  })

  if (physical && (physical.identity !== identity || physical.path !== target))
    throw new Error('Worktree directory changed')

  if (registered) {
    if (!gitStarted || registered.head !== record.baseCommit)
      throw new Error('Worktree registration changed')
    if (physical) {
      const status = await checkoutStatus(target, record.id)

      if (status.dirty || status.ignored || status.operation)
        throw new Error('Worktree has local changes')
    }
    await mutateGit(root, ['worktree', 'remove', '--', target], () => {})
  } else if (physical) await rmdir(target)
  if (gitStarted) {
    const branch = `refs/heads/${record.branch}`

    if ((await commitOf(root, branch)) === record.baseCommit)
      await mutateGit(root, ['update-ref', '-d', branch, record.baseCommit], () => {})
  }
}

export async function addCheckout(
  store: Worktrees,
  record: StoredWorktree,
  root: string,
  forget: (cleaned: boolean, identity?: string) => void,
  guard: () => void,
) {
  let identity: string | undefined
  let gitStarted = false

  try {
    await mkdir(record.worktreeRoot, { mode: 0o700 })
    identity = (await folderIdentity(record.worktreeRoot)).identity
    if (await commitOf(root, `refs/heads/${record.branch}`))
      throw new Error('Worktree branch already exists')
    await mutateGit(
      root,
      ['worktree', 'add', '-b', record.branch, record.worktreeRoot, record.baseCommit],
      () => {
        guard()
        gitStarted = true
      },
    )
    const { physical } = await store.checked(record, true)

    guard()
    store.patch(record.id, { state: 'ready', identity: physical.identity })

    return store.get(record.id)
  } catch (error) {
    const cleaned = await rollbackCheckout(store, record, identity, gitStarted).then(
      () => true,
      () => false,
    )

    forget(cleaned, identity)
    throw error
  }
}
