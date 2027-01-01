// A repository of a project that lives in a folder the person picked on this computer (MEP-2839).
// Nothing is moved or copied: the project's folder gets a link to it, so an Agent finds it where it
// finds the others. Only what is kept here counts; a link made by anyone else gives nothing.
import { lstat, mkdir, readlink, rm, symlink } from 'node:fs/promises'
import path from 'node:path'

import { gitMarker } from '../../project-memory/sources-git.ts'
import { inspectGit } from '../../project-workspaces/git.ts'
import { folderIdentity } from '../../project-workspaces/paths.ts'
import { missingFile } from '../../project-workspaces/store.ts'
import { parseGithubRemote } from '../github-git/remote.ts'

export type RepoKey = { owner: string; teamId: string; projectId: string; fullName: string }

/** The folder picked for one repository, what it was when picked, and its name in the project's folder. */
export type LinkedRepo = RepoKey & { path: string; identity: string; name: string }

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
      item?.name,
    ].every(isText),
  )

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export const sameRepo = (item: RepoKey, key: RepoKey) =>
  item.owner === key.owner &&
  item.teamId === key.teamId &&
  item.projectId === key.projectId &&
  same(item.fullName, key.fullName)

const folderName = (fullName: string) => fullName.split('/')[1] ?? fullName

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
export async function freeName(root: string, fullName: string, taken: string[]): Promise<string> {
  const base = folderName(fullName)

  for (let count = 1; count < 100; count++) {
    const name = count === 1 ? base : `${base}-${String(count)}`

    if (!taken.some((one) => same(one, name)) && !(await at(path.join(root, name)))) return name
  }
  throw new Error('No name left for this repository')
}

/** Puts the link in the project's folder, or leaves it when it is right. Never touches a real folder. */
export async function placeLink(root: string, linked: Pick<LinkedRepo, 'name' | 'path'>) {
  const place = path.join(root, linked.name)

  if (path.dirname(place) !== path.resolve(root)) throw new Error('Invalid repository')
  if (await pointsTo(place, linked.path)) return
  if (await at(place)) throw new Error('Something else is at this place in the project folder')
  await mkdir(root, { recursive: true })
  await symlink(linked.path, place, 'junction')
}

/** Takes the link out of the project's folder; the folder it leads to stays as it is. */
export async function removeLink(root: string, linked: Pick<LinkedRepo, 'name' | 'path'>) {
  const place = path.join(root, linked.name)

  if (await pointsTo(place, linked.path)) await rm(place)
}
