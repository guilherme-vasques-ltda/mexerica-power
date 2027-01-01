// The folders picked on this computer for projects and their repositories (MEP-1314), and who picked
// them, as the operations on them share.
import path from 'node:path'

import { app, BrowserWindow, dialog, safeStorage } from 'electron'

import { agentAccount } from '../agent/http.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'

import { deviceRef, ownerRef, PROJECT_FOLDERS_FILE } from './project-folders-core.ts'
import { OwnFolders } from './project-folders-own.ts'
import { PROJECT_FINDS_FILE, RepoFinds } from './project-repos/finds-store.ts'

let store: OwnFolders | undefined

/** None on a computer with no password vault: what was linked there lasts while the app is open. */
const vault = () =>
  safeStorage.isEncryptionAvailable() &&
  (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
    ? {
        seal: (value: string) => safeStorage.encryptString(value),
        open: (bytes: Buffer) => safeStorage.decryptString(bytes),
      }
    : undefined

/** The folders picked on this computer, in the app's own file. */
export function picked() {
  store ??= new OwnFolders(path.join(appData(), PROJECT_FOLDERS_FILE), vault)

  return store
}

let found: RepoFinds | undefined

/** What the app may find a repository's folder by, in its own file. */
export function finds() {
  found ??= new RepoFinds(path.join(appData(), PROJECT_FINDS_FILE), vault, {
    left: () => picked().read().finds === true,
    note: () => {
      if (!picked().read().finds)
        picked().update((data) => {
          data.finds = true
        })
    },
  })

  return found
}

/** Where the app keeps its own data on this computer. */
export const appData = () => app.getPath('userData')

const UUID = /^[a-f0-9-]{36}$/u

export function projectIdOf(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Invalid id')

  return value
}

/** The pick of the signed-in account for one project of one team. */
export async function keyFor(teamId: string, projectId: string) {
  const account = await agentAccount()

  if (!account.userId) throw new Error('Not signed in')

  return { owner: ownerRef(account.api, account.userId), teamId, projectId }
}

/** This computer, as the server may know it. */
export function device() {
  const identity = readDeviceIdentity()

  return { ref: deviceRef(identity.deviceId), label: identity.label.slice(0, 80) || 'Computer' }
}

/** The native folder picker; null when the person gives up. */
export async function pickFolder(defaultPath: string): Promise<string | null> {
  const parent = BrowserWindow.getFocusedWindow()
  const options = {
    properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
    defaultPath,
  }
  const chosen = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)

  return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
}
