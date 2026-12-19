// The Folders section of a project on this computer (MEP-1314): main picks the folder in a native
// dialog, keeps the path in its own file and tells the server only the state.
import path from 'node:path'

import { app, BrowserWindow, dialog } from 'electron'

import {
  FOLDER_MOVED,
  LOCAL_FOLDER_KINDS,
  folderRequest,
} from '../../src/mexerica/projects/folders-contract.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { folderIdentity } from '../project-workspaces/paths.ts'
import { JsonStore } from '../project-workspaces/store.ts'

import {
  defaultProjectFolder,
  deviceRef,
  isPickedFolders,
  pickedState,
  thisComputer,
  tooBroad,
} from './project-folders-core.ts'

import type { PickedFolders } from './project-folders-core.ts'
import type { ProjectResponse } from '../../src/mexerica/projects/contract.ts'
import type { FolderOperation } from '../../src/mexerica/projects/folders-contract.ts'

let store: JsonStore<PickedFolders> | undefined

const picked = () =>
  (store ??= new JsonStore<PickedFolders>(
    path.join(app.getPath('userData'), 'mexerica-project-folders.json'),
    () => ({ folders: [] }),
    isPickedFolders,
  ))

const UUID = /^[a-f0-9-]{36}$/u

function projectIdOf(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Invalid id')

  return value
}

const pickedFor = (teamId: string, projectId: string) =>
  picked()
    .read()
    .folders.find((item) => item.teamId === teamId && item.projectId === projectId)

function device() {
  const identity = readDeviceIdentity()

  return { ref: deviceRef(identity.deviceId), label: identity.label.slice(0, 80) || 'Computer' }
}

/** Tells the server how this computer stands; an older server without the route is fine. */
async function report(
  teamId: string,
  projectId: string,
  state: Awaited<ReturnType<typeof thisComputer>>,
) {
  try {
    await callJson(
      'PUT',
      `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${projectId}/folders/${state.device}`,
      { label: state.label, folder: state.folder, repos: state.repos },
      15_000,
      await agentAccount(),
    )
  } catch {
    // The state is shown here either way; the next look reports it again.
  }
}

async function look(teamId: string, op: { projectId: unknown; folder: unknown; repos: unknown }) {
  const projectId = projectIdOf(op.projectId)
  const state = await thisComputer(pickedFor(teamId, projectId), op.folder, op.repos, device())

  await report(teamId, projectId, state)

  return state
}

async function choose(teamId: string, op: { projectId: unknown; folder: unknown; repos: unknown }) {
  const projectId = projectIdOf(op.projectId)
  const parent = BrowserWindow.getFocusedWindow()
  const options = {
    properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
    defaultPath: pickedFor(teamId, projectId)?.path ?? defaultProjectFolder(op.folder),
  }
  const chosen = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  const folder = chosen.filePaths[0]

  if (!chosen.canceled && folder) {
    const identity = await folderIdentity(folder)

    if (tooBroad(identity.path)) throw new Error('Choose a folder for this project only')
    picked().update((data) => {
      data.folders = data.folders.filter(
        (item) => !(item.teamId === teamId && item.projectId === projectId),
      )
      data.folders.push({ teamId, projectId, ...identity })
    })
  }

  return look(teamId, op)
}

/** Where a task here works: the chosen folder while it is the same, else the default one. */
async function localFolder(teamId: string, op: { folder: unknown; projectId?: unknown }) {
  if (op.projectId === undefined) return defaultProjectFolder(op.folder)
  const state = await pickedState(pickedFor(teamId, projectIdOf(op.projectId)))

  if (state.folder === 'moved') return null

  return state.root ?? defaultProjectFolder(op.folder)
}

/** A folder operation of a project; local ones never leave this computer. */
export async function runFolders(teamId: string, op: FolderOperation): Promise<ProjectResponse> {
  if (!LOCAL_FOLDER_KINDS.has(op.kind)) {
    const { method, path: route } = folderRequest(teamId, op)

    return {
      ok: true,
      value: await callJson(method, route, undefined, 30_000, await agentAccount()),
    }
  }
  switch (op.kind) {
    case 'localFolder': {
      const folder = await localFolder(teamId, op)

      return folder === null
        ? { ok: false, status: FOLDER_MOVED, message: 'The project folder moved on this computer' }
        : { ok: true, value: folder }
    }
    case 'thisComputer':
      return { ok: true, value: await look(teamId, op) }
    case 'chooseFolder':
      return { ok: true, value: await choose(teamId, op) }
    case 'defaultFolder': {
      const projectId = projectIdOf(op.projectId)

      picked().update((data) => {
        data.folders = data.folders.filter(
          (item) => !(item.teamId === teamId && item.projectId === projectId),
        )
      })

      return { ok: true, value: await look(teamId, op) }
    }
    default:
      throw new Error('Invalid project request')
  }
}
