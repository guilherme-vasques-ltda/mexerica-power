// Where a project lives on this computer (MEP-1314), with no Electron in it so it is tested alone:
// the folder picked for it, checked to still be the same folder, or the default under the home.
import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { PROJECT_FOLDER, isRepoName } from '../../src/mexerica/projects/contract.ts'
import { folderIdentity, isInside } from '../project-workspaces/paths.ts'

import {
  folderName,
  isLinkedRepos,
  linkedFolder,
  placeLink,
  removeLink,
} from './project-repos/linked.ts'

import type {
  FolderState,
  RepoFolder,
  ThisComputer,
} from '../../shared/mexerica/project-folders.ts'
import type { LinkedRepo } from './project-repos/linked.ts'

/** In the app's own data, never in a project. */
export const PROJECT_FOLDERS_FILE = 'mexerica-project-folders.json'

/** A folder picked by one account for one project of one team, and what it was when picked. */
export type PickedFolder = {
  owner: string
  teamId: string
  projectId: string
  path: string
  identity: string
}
/** `repos`, absent until the first one, is beside `folders` so that an older app leaves it alone. */
export type PickedFolders = {
  folders: PickedFolder[]
  repos?: LinkedRepo[]
  /** The app left a file of finds beside this list, so a missing one was taken away. */
  finds?: true
}

export const isPickedFolders = (value: unknown): value is PickedFolders =>
  Array.isArray((value as PickedFolders | null)?.folders) &&
  (value as PickedFolders).folders.every(
    (item) =>
      typeof item.owner === 'string' &&
      typeof item.teamId === 'string' &&
      typeof item.projectId === 'string' &&
      typeof item.path === 'string' &&
      typeof item.identity === 'string',
  ) &&
  ((value as PickedFolders).repos === undefined || isLinkedRepos((value as PickedFolders).repos))

/** The default: the project's folder under the home, never anywhere else. */
export function defaultProjectFolder(folder: unknown, home = os.homedir()): string {
  if (typeof folder !== 'string' || !PROJECT_FOLDER.test(folder)) throw new Error('Invalid folder')

  return path.join(home, ...folder.split('/'))
}

/** The opaque reference the server knows this computer by, for project folders only. */
export const deviceRef = (deviceId: string) =>
  createHash('sha256').update(`mexerica-project-folders\0${deviceId}`).digest('hex').slice(0, 32)

/** Who picked a folder: the server and the signed-in person, so accounts sharing the app never share one. */
export const ownerRef = (api: string, userId: string) =>
  createHash('sha256')
    .update(`mexerica-project-folders\0${api}\0${userId}`)
    .digest('hex')
    .slice(0, 32)

type Key = { owner: string; teamId: string; projectId: string }

const sameKey = (item: Key, key: Key) =>
  item.owner === key.owner && item.teamId === key.teamId && item.projectId === key.projectId

/** The folder this account picked for the project here, if any. */
export const findPicked = (data: PickedFolders, key: Key) =>
  data.folders.find((item) => sameKey(item, key))

/** Replaces this account's pick for the project, or drops it when there is none. */
export function setPicked(
  data: PickedFolders,
  key: Key,
  folder?: { path: string; identity: string },
) {
  data.folders = data.folders.filter((item) => !sameKey(item, key))
  if (folder) data.folders.push({ ...key, ...folder })
}

/** A folder too broad to hand a project: the home itself or a filesystem root. */
export function tooBroad(folder: string, home = os.homedir()): boolean {
  const resolved = path.resolve(folder)

  return resolved === path.resolve(home) || resolved === path.parse(resolved).root
}

/** A folder that holds the app's own data, from where an Agent could write the list of picked ones. */
export const holdsAppData = async (folder: string, data: string) =>
  isInside(folder, await realpath(data).catch(() => data))

/** The picked folder checked again: still the same one, or moved. */
export async function pickedState(picked: PickedFolder | undefined) {
  if (!picked) return { folder: 'default' as FolderState }
  try {
    const now = await folderIdentity(picked.path)

    if (now.identity === picked.identity && now.path === picked.path)
      return { folder: 'chosen' as FolderState, root: picked.path }
  } catch {
    // Gone, not a folder any more, or unreadable: it moved as far as the project knows.
  }

  return { folder: 'moved' as FolderState }
}

async function isGitFolder(folder: string) {
  try {
    const git = await lstat(path.join(folder, '.git'))

    return git.isDirectory() || git.isFile()
  } catch {
    return false
  }
}

/** The links of one project, each in the folder the project has now; one whose folder is gone is taken out. */
export async function settleLinks(root: string, linked: LinkedRepo[]): Promise<LinkedRepo[]> {
  const settled: LinkedRepo[] = []

  for (const item of linked) {
    const here = (await linkedFolder(item)) !== null

    if (!here) await removeLink(item)
    settled.push(
      here
        ? await placeLink(
            root,
            item,
            linked.map((one) => one.name),
          )
        : item,
    )
  }

  return settled
}

/** Each repository's folder: the one linked to it, or the one inside the project's once cloned there. */
export async function repoStates(
  root: string | undefined,
  repos: unknown,
  linked: LinkedRepo[] = [],
): Promise<RepoFolder[]> {
  const names = (Array.isArray(repos) ? repos : []).filter(
    (name): name is string => typeof name === 'string' && isRepoName(name),
  )

  return Promise.all(
    names.slice(0, 20).map(async (fullName) => {
      const link = linked.find((item) => item.fullName.toLowerCase() === fullName.toLowerCase())
      const moved = link !== undefined && (await linkedFolder(link)) === null
      const place = link && !moved ? link.path : root && path.join(root, folderName(fullName))

      return {
        fullName,
        state: place && (await isGitFolder(place)) ? ('ready' as const) : ('missing' as const),
        ...(link ? { linked: { path: link.path, name: link.name, moved } } : {}),
      }
    }),
  )
}

/**
 * What the server hears of the repositories. Where a linked folder is stays on this computer; its name
 * in the project's folder goes along when it is not the repository's own, for the Agent to be told.
 */
export const reportedRepos = (repos: RepoFolder[], named: boolean) =>
  repos.map(({ fullName, state, linked }) => ({
    fullName,
    state,
    ...(named && linked && !linked.moved && linked.name !== folderName(fullName)
      ? { name: linked.name }
      : {}),
  }))

/** This computer's view of a project: where it is here and how each repository stands. */
export async function thisComputer(
  picked: PickedFolder | undefined,
  folder: unknown,
  repos: unknown,
  device: { ref: string; label: string },
  home = os.homedir(),
  linked: LinkedRepo[] = [],
): Promise<ThisComputer> {
  const state = await pickedState(picked)
  const root =
    state.folder === 'default' ? defaultProjectFolder(folder, home) : (state.root ?? undefined)

  return {
    device: device.ref,
    label: device.label,
    folder: state.folder,
    path: root ?? null,
    repos: await repoStates(root, repos, linked),
  }
}
