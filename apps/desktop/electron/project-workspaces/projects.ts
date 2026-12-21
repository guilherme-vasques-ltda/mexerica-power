// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'

import { digest } from '../project-memory/sources-git.ts'

import { repository } from './git.ts'
import { controls, folderIdentity, isInside, requireUuid } from './paths.ts'

import type { Registry } from './registry.ts'
import type { JsonStore } from './store.ts'

export async function authorizeProject(
  registry: JsonStore<Registry>,
  picked: string,
  managedRoot: string,
  guard: () => void,
) {
  const folder = await folderIdentity(picked)

  if (isInside(managedRoot, folder.path)) throw new Error('Choose the source project folder')
  const previous = registry
    .read()
    .projects.find(
      (project) => project.path === folder.path && project.identity === folder.identity,
    )
  const grant = {
    ...folder,
    id: previous?.id ?? randomUUID(),
  }

  guard()
  registry.update((data) => {
    const old = data.projects.find((project) => project.id === grant.id)

    if (old) {
      old.revoked = false
      delete old.parentId
    } else data.projects.push(grant)
  })

  return projectFor(registry, grant.id)
}

export async function findProject(registry: JsonStore<Registry>, folder: string) {
  const physical = await folderIdentity(folder).catch(() => null)

  if (!physical) return null
  const grant = registry
    .read()
    .projects.find(
      (project) =>
        !project.revoked &&
        project.path === physical.path &&
        project.identity === physical.identity,
    )

  return grant ? projectFor(registry, grant.id) : null
}

async function assertParentsActive(registry: JsonStore<Registry>, grant: { parentId?: string }) {
  const seen = new Set<string>()
  let parentId = grant.parentId

  while (parentId) {
    if (seen.has(parentId)) throw new Error('Project folder authorization expired')
    seen.add(parentId)
    const parent = registry.read().projects.find((project) => project.id === parentId)

    if (!parent || parent.revoked) throw new Error('Project folder authorization expired')
    const physical = await folderIdentity(parent.path).catch(() => null)

    if (physical?.identity !== parent.identity)
      throw new Error('Project folder authorization expired')
    parentId = parent.parentId
  }
}

export async function projectFor(registry: JsonStore<Registry>, id: string) {
  const grant = registry.read().projects.find((project) => project.id === requireUuid(id))

  if (!grant) throw new Error('Project folder authorization expired')
  const physical = await folderIdentity(grant.path)

  if (grant.revoked || physical.identity !== grant.identity)
    throw new Error('Project folder authorization expired')
  if (grant.parentId) await assertParentsActive(registry, grant)
  const git = await repository(grant.path)

  return {
    ...grant,
    git,
    projectKey: git?.projectKey ?? digest(`folder\0${grant.path}`),
    baseBranch: git?.branch && git.head ? git.branch : null,
  }
}

export type AuthorizedProject = Awaited<ReturnType<typeof projectFor>>

export function revokeProject(registry: JsonStore<Registry>, id: string) {
  registry.update((data) => {
    const grant = data.projects.find((project) => project.id === requireUuid(id))

    if (!grant) throw new Error('Unknown project folder')
    const pending = [grant.id]
    const seen = new Set<string>()

    while (pending.length) {
      const parentId = pending.pop()

      if (!parentId || seen.has(parentId)) continue
      seen.add(parentId)
      for (const project of data.projects) {
        if (project.id === parentId) project.revoked = true
        else if (project.parentId === parentId) pending.push(project.id)
      }
    }
  })
}

async function childRepository(grant: { path: string }, name: string, managedRoot: string) {
  if (!name || name.startsWith('.') || controls.test(name)) return null
  const child = path.join(grant.path, name)

  if (isInside(managedRoot, child)) return null
  const stat = await lstat(child).catch(() => null)

  if (!stat?.isDirectory()) return null
  const canonical = await realpath(child).catch(() => null)

  if (canonical !== child) return null
  const repo = await repository(child).catch(() => null)

  if (repo?.root !== child || !repo.branch || !repo.head) return null

  return { name, branch: repo.branch }
}

export async function projectRepositories(
  registry: JsonStore<Registry>,
  projectId: string,
  managedRoot: string,
) {
  const project = await projectFor(registry, projectId)
  const names = (await readdir(project.path)).sort((left, right) => left.localeCompare(right, 'en'))
  const found: { name: string; branch: string }[] = []

  for (const name of names) {
    if (found.length >= 20) break
    const child = await childRepository(project, name, managedRoot)

    if (child) found.push(child)
  }

  return found
}
