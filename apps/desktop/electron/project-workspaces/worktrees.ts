// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'

import { inspectGit, mutateGit, repository } from './git.ts'
import {
  branchSlug,
  folderIdentity,
  managedWorktreePath,
  requireUuid,
  safeFolder,
} from './paths.ts'
import { authorizeProject, findProject, projectFor, revokeProject } from './projects.ts'
import {
  conversationBinding,
  requireWorktree,
  validRegistry,
  workspaceRecords,
} from './registry.ts'
import { JsonStore, Serial } from './store.ts'
import { WorktreeStatusCache, gitOperation, verifiedWorktreeStatus } from './worktree-status.ts'

import type { Registry, StoredWorktree } from './registry.ts'

const repositoryLocks = new Serial()
const sessionLocks = new Serial()

export class Worktrees {
  private readonly registry: JsonStore<Registry>
  private readonly cache = new WorktreeStatusCache()

  readonly directory: string

  constructor(directory: string) {
    this.directory = directory
    this.registry = new JsonStore(
      path.join(directory, 'registry.json'),
      () => ({ version: 1, projects: [], worktrees: [], bindings: [] }),
      validRegistry,
    )
  }

  listForUi() {
    return workspaceRecords(this.registry.read())
  }

  get(id: string) {
    return requireWorktree(this.registry.read().worktrees, id)
  }

  binding(sessionId: string) {
    return conversationBinding(this.registry.read(), sessionId)
  }

  authorize(picked: string, guard: () => void) {
    return authorizeProject(this.registry, picked, path.dirname(this.directory), guard)
  }

  findProject(folder: string) {
    return findProject(this.registry, folder)
  }

  project(id: string) {
    return projectFor(this.registry, id)
  }

  revokeProject(id: string) {
    revokeProject(this.registry, id)
  }

  async checked(record: StoredWorktree, recover = false) {
    const target = managedWorktreePath(this.directory, record.repositoryId, record.id)

    if (target !== record.worktreeRoot || record.state === 'closed')
      throw new Error('Worktree is closed')
    const [physical, project] = await Promise.all([
      folderIdentity(target),
      this.project(record.projectId),
    ])

    if (
      physical.path !== target ||
      project.git?.repositoryId !== record.repositoryId ||
      project.projectKey !== record.projectKey ||
      project.path !== record.sourceRoot ||
      (record.identity ? physical.identity !== record.identity : !recover)
    )
      throw new Error('Worktree identity changed')
    const git = await repository(target)

    if (git?.repositoryId !== record.repositoryId) throw new Error('Worktree registration changed')
    if (recover && (git.branch !== record.branch || git.head !== record.baseCommit))
      throw new Error('Incomplete worktree has changed')
    const workspacePath = await safeFolder(target, record.relativeProjectPath)

    if (workspacePath !== record.workspacePath) throw new Error('Unexpected worktree directory')

    return { git, project, physical, workspacePath }
  }

  async effective(id: string) {
    const record = this.get(id)

    if (record.state !== 'ready') throw new Error('Worktree is unavailable')

    return (await this.checked(record)).workspacePath
  }

  patch(id: string, patch: Partial<StoredWorktree>) {
    this.registry.update((data) =>
      Object.assign(
        data.worktrees.find((entry) => entry.id === id)!,
        patch,
      ),
    )
    this.cache.clear(id)
  }

  async reconcile(guard: () => void, id?: string) {
    for (const record of id ? [this.get(id)] : this.registry.read().worktrees) {
      if (record.state !== 'creating' && record.state !== 'ready' && record.state !== 'missing')
        continue
      await repositoryLocks.run(record.repositoryId, async () => {
        const current = this.get(record.id)

        if (current.state === 'closed') return
        const verified = await this.checked(current, !current.identity).catch(() => null)

        guard()
        if (verified && current.state !== 'ready')
          this.patch(current.id, { state: 'ready', identity: verified.physical.identity })
        else if (!verified && current.state !== 'missing')
          this.patch(current.id, { state: 'missing' })
      })
    }
  }

  async create(
    input: { projectId: string; sessionId: string; runtimeId: string; branchSlug: string },
    guard: () => void,
    fromId?: string,
  ) {
    const sessionId = requireUuid(input.sessionId)
    const slug = branchSlug(input.branchSlug)
    const project = await this.project(input.projectId)

    if (!project.git?.branch || !project.git.head)
      throw new Error('Project needs an active Git branch')

    return sessionLocks.run(this.directory + sessionId, () =>
      repositoryLocks.run(project.git!.repositoryId, async () => {
        if (this.binding(sessionId) || this.registry.read().worktrees.length >= 1000)
          throw new Error('Conversation already has a worktree or worktree limit reached')
        const current = await this.project(project.id)
        const git = current.git

        if (!git?.branch || !git.head || git.repositoryId !== project.git?.repositoryId)
          throw new Error('Git repository changed')
        const inherited = fromId ? this.get(fromId) : null
        const baseBranch = inherited?.baseBranch ?? git.branch
        let start = git.head

        if (inherited) {
          const source = await this.checked(inherited)

          if (
            inherited.projectKey !== current.projectKey ||
            !source.git.head ||
            source.git.branch !== inherited.branch ||
            (await gitOperation(inherited.worktreeRoot))
          )
            throw new Error('Source worktree cannot be forked')
          start = source.git.head
        }
        const id = randomUUID()
        const branch = `mep/${slug}-${id.slice(0, 8)}`
        const worktreeRoot = managedWorktreePath(this.directory, git.repositoryId, id)

        await inspectGit(git.root, 'check-ref-format', '--branch', branch)
        if (git.relative) {
          const object = (
            await inspectGit(
              git.root,
              'cat-file',
              '-t',
              `${start}:${git.relative.split(path.sep).join('/')}`,
            )
          ).trim()

          if (object !== 'tree')
            throw new Error('Project subfolder is absent from the source commit')
        }
        await mkdir(path.dirname(worktreeRoot), { recursive: true, mode: 0o700 })
        if ((await realpath(path.dirname(worktreeRoot))) !== path.dirname(worktreeRoot))
          throw new Error('Unexpected worktree storage')
        guard()
        const record: StoredWorktree = {
          id,
          sessionId,
          runtimeId: input.runtimeId,
          projectId: project.id,
          projectKey: current.projectKey,
          repositoryId: git.repositoryId,
          sourceRoot: project.path,
          relativeProjectPath: git.relative,
          worktreeRoot,
          workspacePath: path.join(worktreeRoot, git.relative),
          branch,
          baseBranch,
          baseCommit: start,
          createdAt: Date.now(),
          state: 'creating',
          identity: null,
        }

        this.registry.update((data) => {
          data.worktrees.push(record)
          data.bindings.push({ id, sessionId })
        })
        try {
          await mkdir(worktreeRoot, { mode: 0o700 })
          await mutateGit(git.root, ['worktree', 'add', '-b', branch, worktreeRoot, start], guard)
          const { physical } = await this.checked(record, true)

          this.patch(id, { state: 'ready', identity: physical.identity })
          guard()

          return this.get(id)
        } catch (error) {
          this.patch(id, { sessionId: null })
          throw error
        }
      }),
    )
  }

  async attach(
    input: { id: string; projectId: string; sessionId: string; runtimeId: string },
    guard: () => void,
  ) {
    const sessionId = requireUuid(input.sessionId)
    const record = this.get(input.id)

    return sessionLocks.run(this.directory + sessionId, () =>
      repositoryLocks.run(record.repositoryId, async () => {
        const current = this.get(record.id)
        const project = await this.project(input.projectId)
        const checked = await this.checked(current)

        if (
          current.state !== 'ready' ||
          current.sessionId ||
          this.binding(sessionId) ||
          current.projectKey !== project.projectKey ||
          checked.git.branch !== current.branch ||
          (await gitOperation(current.worktreeRoot))
        )
          throw new Error('Worktree is unavailable for attachment')
        guard()
        this.registry.update((data) => {
          const row = data.worktrees.find((entry) => entry.id === current.id)!

          Object.assign(row, { sessionId, runtimeId: input.runtimeId })
          data.bindings.push({ id: current.id, sessionId })
        })

        return this.get(current.id)
      }),
    )
  }

  readonly serialize = <T>(repositoryId: string, operation: () => Promise<T>) =>
    repositoryLocks.run(repositoryId, operation)

  readonly invalidateStatus = (id: string) => this.cache.clear(id)

  async release(id: string, sessionId: string, guard: () => void) {
    const record = this.get(id)

    return repositoryLocks.run(record.repositoryId, () => {
      guard()
      if (this.get(id).sessionId !== sessionId) return Promise.resolve(false)
      this.patch(id, { sessionId: null })

      return Promise.resolve(true)
    })
  }

  readStatus(record: StoredWorktree) {
    return verifiedWorktreeStatus(record, () => this.checked(record))
  }

  status(id: string) {
    this.get(id)

    return this.cache.read(id, () => this.readStatus(this.get(id)))
  }
}
