// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { digest } from '../project-memory/sources-git.ts'

import { repository } from './git.ts'
import { folderIdentity, isInside, requireUuid } from './paths.ts'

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

    if (old) old.revoked = false
    else data.projects.push(grant)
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

export async function projectFor(registry: JsonStore<Registry>, id: string) {
  const grant = registry.read().projects.find((project) => project.id === requireUuid(id))

  if (!grant) throw new Error('Project folder authorization expired')
  const physical = await folderIdentity(grant.path)

  if (grant.revoked || physical.identity !== grant.identity)
    throw new Error('Project folder authorization expired')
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
    grant.revoked = true
  })
}
