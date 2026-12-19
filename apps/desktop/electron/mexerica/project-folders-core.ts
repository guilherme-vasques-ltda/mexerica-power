// Where a project lives on this computer (MEP-1314), with no Electron in it so it is tested alone:
// the folder picked for it, checked to still be the same folder, or the default under the home.
import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { PROJECT_FOLDER, isRepoName } from '../../src/mexerica/projects/contract.ts'
import { folderIdentity } from '../project-workspaces/paths.ts'

import type {
  FolderState,
  RepoFolder,
  ThisComputer,
} from '../../src/mexerica/projects/folders-contract.ts'

/** A folder picked by one account for one project of one team, and what it was when picked. */
export type PickedFolder = {
  owner: string
  teamId: string
  projectId: string
  path: string
  identity: string
}
export type PickedFolders = { folders: PickedFolder[] }

export const isPickedFolders = (value: unknown): value is PickedFolders =>
  Array.isArray((value as PickedFolders | null)?.folders) &&
  (value as PickedFolders).folders.every(
    (item) =>
      typeof item.owner === 'string' &&
      typeof item.teamId === 'string' &&
      typeof item.projectId === 'string' &&
      typeof item.path === 'string' &&
      typeof item.identity === 'string',
  )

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

/** Each repository's folder inside the project's: ready once cloned there. */
export async function repoStates(root: string | undefined, repos: unknown): Promise<RepoFolder[]> {
  const names = (Array.isArray(repos) ? repos : []).filter(
    (name): name is string => typeof name === 'string' && isRepoName(name),
  )

  return Promise.all(
    names.slice(0, 20).map(async (fullName) => ({
      fullName,
      state:
        root && (await isGitFolder(path.join(root, fullName.split('/')[1] ?? fullName)))
          ? ('ready' as const)
          : ('missing' as const),
    })),
  )
}

/** This computer's view of a project: where it is here and how each repository stands. */
export async function thisComputer(
  picked: PickedFolder | undefined,
  folder: unknown,
  repos: unknown,
  device: { ref: string; label: string },
  home = os.homedir(),
): Promise<ThisComputer> {
  const state = await pickedState(picked)
  const root =
    state.folder === 'default' ? defaultProjectFolder(folder, home) : (state.root ?? undefined)

  return {
    device: device.ref,
    label: device.label,
    folder: state.folder,
    path: root ?? null,
    repos: await repoStates(root, repos),
  }
}
