// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'

import { inspectGit } from './git.ts'
import {
  branchSlug,
  folderIdentity,
  isInside,
  requireUuid,
  setMemberName,
  setMemberPath,
  setRootPath,
} from './paths.ts'
import { conversationBinding, forgetFailedCheckout, workspaceSets } from './registry.ts'
import { checkoutWorktree } from './worktree-checkout.ts'
import { removeEmptyDirectory, rollbackCheckout } from './worktree-cleanup.ts'
import { repositoryLocks, sessionLocks } from './worktree-locks.ts'

import type { Registry, StoredSet, StoredWorktree, WorkspaceSetRecord } from './registry.ts'
import type { Worktrees } from './worktrees.ts'

export type CreateSetInput = {
  projectIds: string[]
  sessionId: string
  runtimeId: string
  branchSlug: string
}

export type SetFolderInput = {
  projectId: string
  repos: string[]
  sessionId: string
  runtimeId: string
  branchSlug: string
}

export function requireWorkspaceSet(registry: Registry, rawId: string): WorkspaceSetRecord {
  const id = requireUuid(rawId)
  const set = workspaceSets(registry).find((item) => item.id === id)

  if (!set) throw new Error('Unknown workspace set')

  return set
}

async function validateProjects(store: Worktrees, input: CreateSetInput) {
  if (
    !Array.isArray(input.projectIds) ||
    input.projectIds.length < 2 ||
    input.projectIds.length > 20
  )
    throw new Error('Workspace set needs between 2 and 20 projects')
  const ids = input.projectIds.map(requireUuid)

  if (new Set(ids).size !== ids.length) throw new Error('Workspace set projects must be distinct')
  const projects = await Promise.all(ids.map((id) => store.project(id)))

  for (const project of projects) {
    if (!project.git?.branch || !project.git.head)
      throw new Error('Project needs an active Git branch')
  }
  const repositories = new Set(projects.map((project) => project.git!.repositoryId))

  if (repositories.size !== projects.length)
    throw new Error('Workspace set repositories must be distinct')

  return projects
}

async function rollbackMembers(store: Worktrees, members: StoredWorktree[]) {
  for (const member of [...members].reverse()) {
    try {
      await rollbackCheckout(store, member, member.identity ?? undefined, true)
      store.registry.update((data) => forgetFailedCheckout(data, member.id, true))
    } catch {
      store.registry.update((data) =>
        forgetFailedCheckout(data, member.id, false, member.identity ?? undefined),
      )
    }
    store.invalidateStatus(member.id)
  }
}

export async function createWorkspaceSet(
  store: Worktrees,
  input: CreateSetInput,
  guard: () => void,
): Promise<WorkspaceSetRecord> {
  const sessionId = requireUuid(input.sessionId)
  const slug = branchSlug(input.branchSlug)
  const projects = await validateProjects(store, input)

  return sessionLocks.run(store.directory + sessionId, async () => {
    const registry = store.registry.read()

    if (
      conversationBinding(registry, sessionId) ||
      (registry.sets ?? []).some((set) => !set.closedAt && set.sessionId === sessionId) ||
      registry.worktrees.length + projects.length > 1000
    )
      throw new Error('Conversation already has a worktree or worktree limit reached')
    const setId = randomUUID()
    const branch = `mep/${slug}-${setId.slice(0, 8)}`

    await inspectGit(projects[0].git!.root, 'check-ref-format', '--branch', branch)
    const root = setRootPath(store.directory, setId)

    await mkdir(root, { recursive: true, mode: 0o700 })
    if (!(await lstat(root)).isDirectory() || (await realpath(root)) !== root)
      throw new Error('Unexpected worktree storage')
    const used = new Set<string>()
    const planned = projects.map((project) => ({
      project,
      name: setMemberName(path.basename(project.path), used),
    }))
    const created: StoredWorktree[] = []
    let failedId: string | null = null

    try {
      for (const { project, name } of planned) {
        failedId = project.id
        const member = await repositoryLocks.run(project.git!.repositoryId, () =>
          checkoutWorktree(
            store,
            project,
            {
              id: randomUUID(),
              sessionId,
              runtimeId: input.runtimeId,
              branch,
              bind: false,
              setId,
              root: setMemberPath(store.directory, setId, name),
            },
            guard,
          ),
        )

        created.push(member)
      }
      failedId = null
      guard()
      const record: StoredSet = {
        id: setId,
        slug,
        branch,
        root,
        sessionId,
        runtimeId: input.runtimeId,
        members: created.map((member) => member.id),
        createdAt: Date.now(),
      }

      store.registry.update((data) => {
        data.sets = [...(data.sets ?? []), record]
      })
    } catch {
      await rollbackMembers(store, created)
      await removeEmptyDirectory(root)
      if (failedId) throw new Error(`Workspace set checkout failed for project ${failedId}`)
      throw new Error('Workspace set could not be saved')
    }

    const stored = workspaceSets(store.registry.read()).find((item) => item.id === setId)

    if (!stored) throw new Error('Unknown workspace set')

    return stored
  })
}

export async function createFolderSet(store: Worktrees, input: SetFolderInput, guard: () => void) {
  requireUuid(input.sessionId)
  branchSlug(input.branchSlug)
  if (!Array.isArray(input.repos) || input.repos.length < 2 || input.repos.length > 20)
    throw new Error('Workspace set needs between 2 and 20 repositories')
  if (
    input.repos.some((name) => typeof name !== 'string') ||
    new Set(input.repos).size !== input.repos.length
  )
    throw new Error('Workspace set repositories must be distinct')
  const parent = await store.project(input.projectId)

  if (store.registry.read().projects.some((grant) => grant.id === parent.id && grant.parentId))
    throw new Error('Choose the source project folder')
  const managedRoot = path.dirname(store.directory)
  const available = new Set((await store.projectRepositories(parent.id)).map((entry) => entry.name))
  const folders: { path: string; identity: string }[] = []

  for (const name of input.repos) {
    if (!available.has(name)) throw new Error('Unknown project repository')
    const childPath = path.join(parent.path, name)
    const folder = await folderIdentity(childPath)

    if (folder.path !== childPath || isInside(managedRoot, childPath))
      throw new Error('Unknown project repository')
    folders.push(folder)
  }
  guard()
  const projectIds: string[] = []

  store.registry.update((data) => {
    for (const folder of folders) {
      const existing = data.projects.find(
        (project) =>
          !project.revoked && project.path === folder.path && project.identity === folder.identity,
      )

      if (existing) {
        projectIds.push(existing.id)
        continue
      }
      const id = randomUUID()

      data.projects.push({ ...folder, id, parentId: parent.id })
      projectIds.push(id)
    }
  })

  return store.createSet(
    {
      projectIds,
      sessionId: input.sessionId,
      runtimeId: input.runtimeId,
      branchSlug: input.branchSlug,
    },
    guard,
  )
}
