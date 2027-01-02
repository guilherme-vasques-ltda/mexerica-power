// A repository of a project that lives in a folder the person picked on this computer (MEP-2839).
// Nothing is moved or copied: the project's folder gets a link to it, so an Agent finds it where it
// finds the others. Only what is kept here counts; a link made by anyone else gives nothing.
import { lstat, mkdir, readlink, rename, rm, symlink } from 'node:fs/promises'
import path from 'node:path'

import { gitMarker } from '../../project-memory/sources-git.ts'
import { inspectGit } from '../../project-workspaces/git.ts'
import { folderIdentity } from '../../project-workspaces/paths.ts'
import { missingFile } from '../../project-workspaces/store.ts'
import { parseGithubRemote } from '../github-git/remote.ts'

export type RepoKey = { owner: string; teamId: string; projectId: string; fullName: string }

/** The folder picked for one repository, what it was when picked, and where its link is: `root/name`. */
export type LinkedRepo = RepoKey & {
  path: string
  identity: string
  root: string
  name: string
  /** The app found it: it stands only while the project is its person's alone. */
  auto?: true
}

const isText = (value: unknown) => typeof value === 'string'

export const isLinkedRepos = (value: unknown): value is LinkedRepo[] =>
  Array.isArray(value) &&
  value.every((item: Partial<LinkedRepo> | null) =>
    [
      item?.owner,
      item?.teamId,
      item?.projectId,
      item?.fullName,
      item?.path,
      item?.identity,
      item?.root,
      item?.name,
    ].every(isText),
  )

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export const sameRepo = (item: RepoKey, key: RepoKey) =>
  item.owner === key.owner &&
  item.teamId === key.teamId &&
  item.projectId === key.projectId &&
  same(item.fullName, key.fullName)

/** The folder a repository is cloned into inside its project's folder. */
export const folderName = (fullName: string) => fullName.split('/')[1] ?? fullName

/** Whether a folder is a checkout of this GitHub repository: one of its remotes points there. */
export async function isCheckoutOf(folder: string, fullName: string): Promise<boolean> {
  const marker = await gitMarker(folder).catch(() => null)

  if (!marker?.isDirectory() && !marker?.isFile()) return false
  const remotes = await inspectGit(
    folder,
    'config',
    '--get-regexp',
    String.raw`^remote\..*\.url$`,
  ).catch(() => '')

  return remotes.split('\n').some((line) => {
    const remote = parseGithubRemote(line.slice(line.indexOf(' ') + 1).trim())

    return remote !== null && same(`${remote.owner}/${remote.repo}`, fullName)
  })
}

/** The picked folder while it is still the same one; null once it moved or was replaced. */
export async function linkedFolder(linked: LinkedRepo): Promise<string | null> {
  const now = await folderIdentity(linked.path).catch(() => null)

  return now?.identity === linked.identity && now.path === linked.path ? linked.path : null
}

async function at(place: string) {
  return lstat(place).catch((error: unknown) => {
    if (missingFile(error)) return null
    throw error
  })
}

async function pointsTo(place: string, target: string): Promise<boolean> {
  const now = await readlink(place).catch(() => null)

  return now !== null && path.resolve(path.dirname(place), now) === path.resolve(target)
}

/** A name for the link that nothing in the project's folder has, the repository's own when it is free. */
async function freeName(root: string, fullName: string, taken: string[]): Promise<string> {
  const base = folderName(fullName)

  for (let count = 1; count < 100; count++) {
    const name = count === 1 ? base : `${base}-${String(count)}`

    if (!taken.some((one) => same(one, name)) && !(await at(path.join(root, name)))) return name
  }
  throw new Error('No name left for this repository')
}

/**
 * Puts the link in the project's folder and answers where it is. What is already there stays: a copy
 * of the repository, or anything else with its name, makes the link take another one.
 */
export async function placeLink(
  root: string,
  linked: Omit<LinkedRepo, 'root' | 'name'> & Partial<LinkedRepo>,
  taken: string[] = [],
): Promise<LinkedRepo> {
  const { name, root: before } = linked
  const kept = name !== undefined && path.basename(name) === name && !/^\.{0,2}$/u.test(name)

  if (kept && before === root && (await pointsTo(path.join(root, name), linked.path)))
    return { ...linked, root, name }
  await mkdir(root, { recursive: true })
  const next =
    kept && !(await at(path.join(root, name))) ? name : await freeName(root, linked.fullName, taken)

  await symlink(linked.path, path.join(root, next), 'junction')
  const placed = { ...linked, root, name: next }

  if (kept && before !== undefined && before !== root)
    await removeLink({ ...placed, root: before, name })

  return placed
}

/** The link to this folder that is already there under the repository's own name, left from before. */
export async function adoptedLink<T extends RepoKey & { path: string }>(root: string, linked: T) {
  const name = folderName(linked.fullName)

  return (await pointsTo(path.join(root, name), linked.path))
    ? { ...linked, root, name }
    : undefined
}

/** Takes the link out of the project's folder; the folder it leads to stays as it is. */
export async function removeLink({ root, name, path: target }: LinkedRepo) {
  const place = path.join(root, name)

  if (await pointsTo(place, target)) await rm(place)
}

/** Changes the folder a repository is linked to: the new link is there before the old one goes. */
export async function swapLink(before: LinkedRepo, next: LinkedRepo): Promise<LinkedRepo> {
  await removeLink(before)
  if (before.root !== next.root || (await at(path.join(next.root, before.name)))) return next
  await rename(path.join(next.root, next.name), path.join(next.root, before.name))

  return { ...next, name: before.name }
}
