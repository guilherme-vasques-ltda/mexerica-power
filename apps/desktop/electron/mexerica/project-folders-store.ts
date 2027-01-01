// The folders picked on this computer for projects and their repositories (MEP-1314), and who picked
// them, as the operations on them share.
import path from 'node:path'

import { app, BrowserWindow, dialog } from 'electron'

import { agentAccount } from '../agent/http.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { JsonStore } from '../project-workspaces/store.ts'

import {
  deviceRef,
  isPickedFolders,
  ownerRef,
  PROJECT_FOLDERS_FILE,
} from './project-folders-core.ts'

import type { PickedFolders } from './project-folders-core.ts'

let store: JsonStore<PickedFolders> | undefined

/** The folders picked on this computer, in the app's own file. */
export function picked() {
  store ??= new JsonStore<PickedFolders>(
    path.join(appData(), PROJECT_FOLDERS_FILE),
    () => ({ folders: [] }),
    isPickedFolders,
  )

  return store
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
