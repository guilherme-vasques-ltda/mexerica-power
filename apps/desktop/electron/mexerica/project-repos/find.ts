// Finds the folder of a repository that is already in a person's own project (MEP-2944), among those the
// app itself wrote down one by one: located for another project of theirs, or cloned by the app. No
// folder is listed or searched. One is linked, and the person is told; of two, they choose.
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

import { inspectGit } from '../../project-workspaces/git.ts'
import { folderIdentity, isInside } from '../../project-workspaces/paths.ts'
import { parseGithubRemote } from '../github-git/remote.ts'
import { standsApart } from '../project-bot-folder/apart.ts'
import { holdsAppData, tooBroad } from '../project-folders-core.ts'

import { adoptedLink, folderName, isCheckoutOf, placeLink, removeLink, sameRepo } from './linked.ts'

import type { FoundFolders } from '../../../shared/mexerica/project-found.ts'
import type { RepoFinds } from './finds-store.ts'
import type { LinkedRepo, RepoKey } from './linked.ts'

export type FindProject = {
  id: string
  name: string
  folder: string
  visibility: string
  createdBy: string
  repos: { fullName: string; useWithBots?: boolean }[]
}

export type FindDeps = {
  userId: string
  owner: string
  appData: string
  projects: () => Promise<FindProject[]>
  localFolder: (target: { projectId: string; folder: string }) => Promise<string | null>
  /** Where the person's projects are on this computer, picked or by default. */
  roots: (projects: FindProject[]) => string[]
  /** Where the reserved Bots of this computer work. */
  apart: (projectId: string) => Promise<string[]>
  cloning: (projectId: string) => string[]
  links: { read: () => LinkedRepo[]; write: (links: LinkedRepo[]) => void }
  finds: RepoFinds
}

type Recorded = { fullName: string; path: string; identity: string; projectId?: string }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** A project only its person sees: the only kind whose repositories are linked without being asked. */
export const ownProject = (project: FindProject | undefined, userId: string) =>
  project?.visibility === 'private' && project.createdBy === userId

/** Whether the folder itself says it is this repository: its own settings, and one address only. */
async function comesFrom(folder: string, fullName: string): Promise<boolean> {
  const marker = await lstat(path.join(folder, '.git')).catch(() => null)

  if (!marker?.isDirectory()) return false
  const urls = await inspectGit(
    folder,
    'config',
    '--local',
    '--no-includes',
    '--null',
    '--get-all',
    'remote.origin.url',
  ).catch(() => '')
  const [url, ...others] = urls.split('\0').filter(Boolean)
  const remote = url && others.length === 0 ? parseGithubRemote(url) : null

  return remote !== null && same(`${remote.owner}/${remote.repo}`, fullName)
}

/** What the app wrote down for this repository, for the same person and team, each folder once. */
function recorded(key: RepoKey, deps: FindDeps): Recorded[] {
  const mine = (item: { owner: string; teamId: string; fullName: string }) =>
    item.owner === key.owner && item.teamId === key.teamId && same(item.fullName, key.fullName)
  const located = deps.links
    .read()
    .filter((item) => mine(item) && !item.auto && item.projectId !== key.projectId)
  const all: Recorded[] = [...located, ...(deps.finds.clones() ?? []).filter(mine)]

  return all.filter((item, at) => all.findIndex((other) => other.path === item.path) === at)
}

type Place = { root: string; apart: string[]; known: string[] }

async function usable(item: Recorded, { root, apart, known }: Place, deps: FindDeps) {
  const now = await folderIdentity(item.path).catch(() => null)

  if (now?.identity !== item.identity || now.path !== item.path) return false
  if (tooBroad(now.path) || isInside(now.path, root) || isInside(root, now.path)) return false
  if (await holdsAppData(now.path, deps.appData)) return false
  // One that holds another project, or another folder written down, would give more than the repository.
  if (known.some((other) => other !== now.path && isInside(now.path, other))) return false

  return (
    (await standsApart(now.path, apart, deps.links.read())) &&
    (await comesFrom(now.path, item.fullName))
  )
}

const real = (folder: string) => realpath(folder).catch(() => folder)

async function candidates(
  teamId: string,
  project: FindProject,
  all: FindProject[],
  deps: FindDeps,
) {
  const found: { key: RepoKey; folders: Recorded[] }[] = []

  if (!ownProject(project, deps.userId) || deps.finds.clones() === undefined) return { found }
  const open = project.repos.flatMap(({ fullName, useWithBots }) => {
    const key = { owner: deps.owner, teamId, projectId: project.id, fullName }
    const taken =
      useWithBots === false ||
      deps.finds.declined(key) ||
      deps.links.read().some((item) => sameRepo(item, key)) ||
      deps.cloning(project.id).some((name) => same(name, fullName))

    return !taken && recorded(key, deps).length > 0 ? [key] : []
  })

  if (open.length === 0) return { found }
  const picked = await deps.localFolder({ projectId: project.id, folder: project.folder })

  if (picked === null) return { found }
  const root = await real(picked)
  const known = await Promise.all(
    [
      ...deps.roots(all),
      ...deps.links.read().flatMap((item) => [item.path, item.root]),
      ...(deps.finds.clones() ?? []).map((item) => item.path),
    ].map(real),
  )
  const place = { root, apart: await deps.apart(project.id), known }

  for (const key of open) {
    // The project already has its own copy.
    if (await isCheckoutOf(path.join(root, folderName(key.fullName)), key.fullName)) continue
    const folders: Recorded[] = []

    for (const item of recorded(key, deps)) if (await usable(item, place, deps)) folders.push(item)
    if (folders.length > 0) found.push({ key, folders })
  }

  return { found, root: picked }
}

async function link(root: string, key: RepoKey, folder: Recorded, deps: FindDeps) {
  const before = deps.links.read()
  const wanted = { ...key, path: folder.path, identity: folder.identity, auto: true as const }
  const placed = await placeLink(
    root,
    (await adoptedLink(root, wanted)) ?? wanted,
    before.flatMap((item) => (item.root === root ? [item.name] : [])),
  )

  // Someone located it meanwhile: theirs stands.
  if (deps.links.read().some((item) => sameRepo(item, key))) return false
  deps.links.write([...deps.links.read(), placed])

  return true
}

async function projectOf(projectId: string, deps: FindDeps) {
  const all = await deps.projects()
  const project = all.find((item) => item.id === projectId)

  if (!project) throw new Error('Invalid project')

  return { all, project }
}

/** Links what has one folder only, and answers what was linked and what the person has to choose. */
export async function findFolders(
  teamId: string,
  projectId: string,
  deps: FindDeps,
): Promise<FoundFolders> {
  const { all, project } = await projectOf(projectId, deps)
  const { found, root } = await candidates(teamId, project, all, deps)
  const answer: FoundFolders = { linked: [], choices: [] }

  for (const { key, folders } of found) {
    const [first, ...others] = folders

    if (others.length > 0)
      answer.choices.push({ fullName: key.fullName, folders: folders.map((item) => item.path) })
    else if (root !== undefined && (await link(root, key, first, deps))) {
      const also = all.find((item) => item.id === first.projectId)?.name

      answer.linked.push({ fullName: key.fullName, path: first.path, ...(also ? { also } : {}) })
    }
  }

  return answer
}

/** The one the person chose of several: it has to be among them still. */
export async function chooseFound(
  teamId: string,
  op: { projectId: string; fullName: string; path: string },
  deps: FindDeps,
): Promise<boolean> {
  const { all, project } = await projectOf(op.projectId, deps)
  const { found, root } = await candidates(teamId, project, all, deps)
  const one = found.find(({ key }) => key.fullName === op.fullName)
  const folder = one?.folders.find((item) => item.path === op.path)

  return one !== undefined && folder !== undefined && root !== undefined
    ? link(root, one.key, folder, deps)
    : false
}

/**
 * What the app linked by itself stands only while the project is its person's alone and has the
 * repository. Answers which of these links stand, and takes the others out.
 */
export async function standingLinks(
  projects: FindProject[],
  deps: Pick<FindDeps, 'userId' | 'owner' | 'links'>,
): Promise<(link: LinkedRepo) => boolean> {
  const stands = (item: LinkedRepo) => {
    const project = projects.find(({ id }) => id === item.projectId)

    return (
      item.owner === deps.owner &&
      ownProject(project, deps.userId) &&
      project?.repos.some(
        (repo) => same(repo.fullName, item.fullName) && repo.useWithBots !== false,
      ) === true
    )
  }
  const gone = (item: LinkedRepo) =>
    item.auto === true && item.owner === deps.owner && !stands(item)
  const over = deps.links.read().filter(gone)

  if (over.length > 0) {
    deps.links.write(deps.links.read().filter((item) => !gone(item)))
    await Promise.all(over.map((item) => removeLink(item).catch(() => undefined)))
  }

  return stands
}
