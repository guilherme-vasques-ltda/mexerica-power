// The Folders section of a project on this computer (MEP-1314): main picks the folder in a native
// dialog, keeps the path in its own file and tells the server only the state.
import path from 'node:path'

import { app, BrowserWindow, dialog, shell } from 'electron'

import { FOLDER_MOVED, folderRequest } from '../../shared/mexerica/project-folders.ts'
import { accountGone } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { parseProject, projectRequest } from '../../src/mexerica/projects/contract.ts'
import { folderIdentity } from '../project-workspaces/paths.ts'
import { JsonStore } from '../project-workspaces/store.ts'

import { cancelClone, cloneStates, startClone } from './project-clone/clone.ts'
import { CLONE_GENERIC_ERROR, runRepoClone } from './project-clone/repo-operation.ts'
import { runProjectFiles } from './project-files.ts'
import { LOCAL_GENERIC_ERROR, runLocalStart } from './project-start/operations.ts'
import {
  defaultProjectFolder,
  deviceRef,
  findPicked,
  isPickedFolders,
  ownerRef,
  pickedState,
  setPicked,
  thisComputer,
  tooBroad,
} from './project-folders-core.ts'

import type { FolderOperation } from '../../shared/mexerica/project-folders.ts'
import type { PickedFolders } from './project-folders-core.ts'

type ProjectResponse = { ok: true; value: unknown } | { ok: false; status: number; message: string }

let store: JsonStore<PickedFolders> | undefined

function picked() {
  store ??= new JsonStore<PickedFolders>(
    path.join(app.getPath('userData'), 'mexerica-project-folders.json'),
    () => ({ folders: [] }),
    isPickedFolders,
  )

  return store
}

const UUID = /^[a-f0-9-]{36}$/u

function projectIdOf(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Invalid id')

  return value
}

/** The pick of the signed-in account for one project of one team. */
async function keyFor(teamId: string, projectId: string) {
  const account = await agentAccount()

  if (!account.userId) throw new Error('Not signed in')

  return { owner: ownerRef(account.api, account.userId), teamId, projectId }
}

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
  const key = await keyFor(teamId, projectId)
  const state = await thisComputer(findPicked(picked().read(), key), op.folder, op.repos, device())

  await report(teamId, projectId, state)

  return state
}

async function choose(teamId: string, op: { projectId: unknown; folder: unknown; repos: unknown }) {
  const key = await keyFor(teamId, projectIdOf(op.projectId))
  const parent = BrowserWindow.getFocusedWindow()
  const options = {
    properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
    defaultPath: findPicked(picked().read(), key)?.path ?? defaultProjectFolder(op.folder),
  }
  const chosen = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  const folder = chosen.filePaths[0]

  if (!chosen.canceled && folder) {
    const identity = await folderIdentity(folder)

    if (tooBroad(identity.path)) throw new Error('Choose a folder for this project only')
    picked().update((data) => setPicked(data, key, identity))
  }

  return look(teamId, op)
}

/** Where a task here works: the chosen folder while it is the same, else the default one. */
async function localFolder(teamId: string, op: { folder: unknown; projectId?: unknown }) {
  if (op.projectId === undefined) return defaultProjectFolder(op.folder)
  const key = await keyFor(teamId, projectIdOf(op.projectId))
  const state = await pickedState(findPicked(picked().read(), key))

  if (state.folder === 'moved') return null

  return state.root ?? defaultProjectFolder(op.folder)
}

/** Where a project conversation moving onto this computer works, resolved here; null when it moved. */
export const projectFolderHere = (teamId: string, projectId: string, folder: string) =>
  localFolder(teamId, { projectId, folder })

/** A folder operation of a project; local ones never leave this computer. */
export async function runFolders(teamId: string, op: FolderOperation): Promise<ProjectResponse> {
  if (op.kind === 'folders' || op.kind === 'forgetComputer') {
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
      const key = await keyFor(teamId, projectIdOf(op.projectId))

      picked().update((data) => setPicked(data, key))

      return { ok: true, value: await look(teamId, op) }
    }
    case 'cloneRepo':
      try {
        const account = await agentAccount()

        return await runRepoClone(teamId, op, {
          account,
          listRoute: (id) => projectRequest(id, { kind: 'list' }).path,
          parseProject,
          fetchProjects: (route) => callJson('GET', route, undefined, 15_000, account),
          localFolder: (target) => localFolder(teamId, target),
          startClone: (input, ctx) => startClone(teamId, input, ctx),
          look: (target) => look(teamId, target),
        })
      } catch (error) {
        if (accountGone(error)) throw error

        return { ok: false, status: 400, message: CLONE_GENERIC_ERROR }
      }
    case 'clones':
      try {
        const projectId = projectIdOf(op.projectId)

        return { ok: true, value: cloneStates(await agentAccount(), teamId, projectId) }
      } catch {
        return { ok: false, status: 400, message: CLONE_GENERIC_ERROR }
      }
    case 'cancelClone':
      try {
        const projectId = projectIdOf(op.projectId)

        return {
          ok: true,
          value: cancelClone(await agentAccount(), teamId, projectId, op.fullName),
        }
      } catch {
        return { ok: false, status: 400, message: CLONE_GENERIC_ERROR }
      }
    case 'searchFiles':
    case 'revealFile': {
      const account = await agentAccount()

      return {
        ok: true,
        value: await runProjectFiles(op, {
          projects: async () => {
            const { path: route } = projectRequest(teamId, { kind: 'list' })
            const answer = await callJson<{ projects?: unknown[] }>(
              'GET',
              route,
              undefined,
              8_000,
              account,
            )

            return (answer.projects ?? []).flatMap((item) => parseProject(item) ?? [])
          },
          localFolder: (target) => localFolder(teamId, target),
          reveal: (file) => shell.showItemInFolder(file),
        }),
      }
    }
    case 'startFromScratch':
    case 'localRepos':
    case 'publishLocal':
      try {
        const account = await agentAccount()

        return await runLocalStart(teamId, op, {
          account,
          listRoute: (id) => projectRequest(id, { kind: 'list' }).path,
          parseProject,
          fetchProjects: (route) => callJson('GET', route, undefined, 15_000, account),
          localFolder: (target) => localFolder(teamId, target),
          look: (target) => look(teamId, target),
        })
      } catch {
        return { ok: false, status: 400, message: LOCAL_GENERIC_ERROR }
      }
  }
}
