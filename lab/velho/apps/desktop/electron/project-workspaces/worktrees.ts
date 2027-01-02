// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import path from 'node:path'

import { repository } from './git.ts'
import { branchSlug, expectedRoot, folderIdentity, requireUuid, safeFolder } from './paths.ts'
import {
  authorizeProject,
  findProject,
  projectFor,
  projectRepositories as createProjectRepositories,
  revokeProject,
} from './projects.ts'
import {
  conversationBinding,
  requireWorktree,
  validRegistry,
  workspaceRecords,
  workspaceSets,
} from './registry.ts'
import { JsonStore } from './store.ts'
import { checkoutWorktree } from './worktree-checkout.ts'
import { repositoryLocks, sessionLocks } from './worktree-locks.ts'
import { workspaceSetAction, workspaceSetStatus } from './worktree-set-actions.ts'
import { createFolderSet, createWorkspaceSet, requireWorkspaceSet } from './worktree-sets.ts'
import { WorktreeStatusCache, gitOperation, verifiedWorktreeStatus } from './worktree-status.ts'

import type { Registry, StoredWorktree, WorkspaceSetRecord } from './registry.ts'
import type { CreateCopyInput } from './worktree-checkout.ts'
import type { SetAction, SetActionAuthorize, SetActionMaintain } from './worktree-set-actions.ts'
import type { CreateSetInput, SetFolderInput } from './worktree-sets.ts'

const emptyRegistry = (): Registry => ({ version: 1, projects: [], worktrees: [], bindings: [] })

export class Worktrees {
  readonly registry: JsonStore<Registry>
  private readonly cache = new WorktreeStatusCache()

  readonly directory: string

  constructor(directory: string) {
    this.directory = directory
    this.registry = new JsonStore(
      path.join(directory, 'registry.json'),
      emptyRegistry,
      validRegistry,
      emptyRegistry,
    )
  }

  listForUi() {
    return workspaceRecords(this.registry.read())
  }

  get(id: string) {
    return requireWorktree(this.registry.read().worktrees, id)
  }

  binding(sessionId: string) {
    return conversationBinding(this.registry.readIntact(), sessionId)
  }

  openSetMember(id: string) {
    return (this.registry.read().sets ?? []).some(
      (set) => !set.closedAt && set.members.includes(id),
    )
  }

  setBinding(sessionId: string) {
    return workspaceSets(this.registry.readIntact()).find(
      (set) => !set.closedAt && set.sessionId === sessionId,
    )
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

  projectRepositories(projectId: string) {
    return createProjectRepositories(this.registry, projectId, path.dirname(this.directory))
  }

  async checked(record: StoredWorktree, recover = false) {
    const target = expectedRoot(this.directory, record)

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

  async create(input: CreateCopyInput, guard: () => void, fromId?: string) {
    const sessionId = requireUuid(input.sessionId)
    const slug = branchSlug(input.branchSlug)
    const project = await this.project(input.projectId)

    if (!project.git?.branch || !project.git.head)
      throw new Error('Project needs an active Git branch')

    return sessionLocks.run(this.directory + sessionId, () =>
      repositoryLocks.run(project.git!.repositoryId, async () => {
        const registry = this.registry.read()

        if (
          this.binding(sessionId) ||
          registry.sets?.some((set) => !set.closedAt && set.sessionId === sessionId) ||
          registry.worktrees.length >= 1000
        )
          throw new Error('Conversation already has a worktree or worktree limit reached')
        const id = randomUUID()

        return checkoutWorktree(
          this,
          project,
          {
            id,
            sessionId,
            runtimeId: input.runtimeId,
            branch: `mep/${slug}-${id.slice(0, 8)}`,
            bind: true,
            fromId,
            snapshot: input.snapshot === true,
          },
          guard,
        )
      }),
    )
  }

  createSet(input: CreateSetInput, guard: () => void): Promise<WorkspaceSetRecord> {
    return createWorkspaceSet(this, input, guard)
  }

  createSetInFolder(input: SetFolderInput, guard: () => void) {
    return createFolderSet(this, input, guard)
  }

  getSet(id: string) {
    return requireWorkspaceSet(this.registry.read(), id)
  }

  listSets() {
    return workspaceSets(this.registry.read())
  }

  setStatus(id: string) {
    return workspaceSetStatus(this, id)
  }

  setAction(
    id: string,
    action: SetAction,
    authorize: SetActionAuthorize,
    guard: () => void,
    maintain: SetActionMaintain,
  ) {
    return workspaceSetAction(this, id, action, authorize, guard, maintain)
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
          (this.registry.read().sets ?? []).some(
            (set) => !set.closedAt && set.members.includes(current.id),
          ) ||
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
      if (this.openSetMember(id))
        throw new Error('Workspace set members cannot be detached individually')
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
