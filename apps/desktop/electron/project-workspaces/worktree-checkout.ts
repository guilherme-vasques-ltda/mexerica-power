// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'

import { inspectGit } from './git.ts'
import { managedWorktreePath, setMemberPath } from './paths.ts'
import { forgetFailedCheckout } from './registry.ts'
import { snapshotCommit } from './snapshot.ts'
import { addCheckout } from './worktree-cleanup.ts'
import { gitOperation } from './worktree-status.ts'

import type { AuthorizedProject } from './projects.ts'
import type { StoredWorktree } from './registry.ts'
import type { Worktrees } from './worktrees.ts'

export type CreateCopyInput = {
  projectId: string
  sessionId: string
  runtimeId: string
  branchSlug: string
  snapshot?: boolean
}

export type CheckoutInput = {
  id: string
  sessionId: string
  runtimeId: string
  branch: string
  bind: boolean
  fromId?: string
  /** The copy starts from the project as it is on disk, uncommitted changes included. */
  snapshot?: boolean
  setId?: string
  root?: string
}

export async function checkoutWorktree(
  store: Worktrees,
  project: AuthorizedProject,
  input: CheckoutInput,
  guard: () => void,
): Promise<StoredWorktree> {
  const current = await store.project(project.id)
  const git = current.git

  if (!git?.branch || !git.head || git.repositoryId !== project.git?.repositoryId)
    throw new Error('Git repository changed')
  const inherited = input.fromId ? store.get(input.fromId) : null
  const baseBranch = inherited?.baseBranch ?? git.branch
  let start = git.head

  if (inherited) {
    const source = await store.checked(inherited)

    if (
      inherited.projectKey !== current.projectKey ||
      !source.git.head ||
      source.git.branch !== inherited.branch ||
      (await gitOperation(inherited.worktreeRoot))
    )
      throw new Error('Source worktree cannot be forked')
    start = source.git.head
  } else if (input.snapshot) start = await snapshotCommit(git.root, git.head, guard)
  const worktreeRoot = input.setId
    ? setMemberPath(store.directory, input.setId, path.basename(input.root ?? ''))
    : managedWorktreePath(store.directory, git.repositoryId, input.id)

  if (input.root !== undefined && input.root !== worktreeRoot)
    throw new Error('Unexpected worktree storage')

  await inspectGit(git.root, 'check-ref-format', '--branch', input.branch)
  if (git.relative) {
    const object = (
      await inspectGit(
        git.root,
        'cat-file',
        '-t',
        `${start}:${git.relative.split(path.sep).join('/')}`,
      )
    ).trim()

    if (object !== 'tree') throw new Error('Project subfolder is absent from the source commit')
  }
  await mkdir(path.dirname(worktreeRoot), { recursive: true, mode: 0o700 })
  if ((await realpath(path.dirname(worktreeRoot))) !== path.dirname(worktreeRoot))
    throw new Error('Unexpected worktree storage')
  guard()
  const record: StoredWorktree = {
    id: input.id,
    sessionId: input.sessionId,
    runtimeId: input.runtimeId,
    projectId: project.id,
    projectKey: current.projectKey,
    repositoryId: git.repositoryId,
    sourceRoot: project.path,
    relativeProjectPath: git.relative,
    worktreeRoot,
    workspacePath: path.join(worktreeRoot, git.relative),
    branch: input.branch,
    baseBranch,
    baseCommit: start,
    createdAt: Date.now(),
    state: 'creating',
    identity: null,
    ...(input.setId ? { setId: input.setId } : {}),
    ...(input.snapshot && { forPlan: true }),
  }

  store.registry.update((data) => {
    data.worktrees.push(record)
    if (input.bind) data.bindings.push({ id: input.id, sessionId: input.sessionId })
  })

  return addCheckout(
    store,
    record,
    git.root,
    (cleaned, identity) =>
      store.registry.update((data) => forgetFailedCheckout(data, input.id, cleaned, identity)),
    guard,
  )
}
