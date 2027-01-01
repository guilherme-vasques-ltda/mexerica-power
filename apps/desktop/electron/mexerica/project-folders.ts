// The Folders section of a project on this computer (MEP-1314): main picks the folder in a native
// dialog, keeps the path in its own file and tells the server only the state.
import { shell } from 'electron'

import { FOLDER_MOVED, folderRequest } from '../../shared/mexerica/project-folders.ts'
import { accountGone } from '../account-request.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { parseProject, projectRequest } from '../../src/mexerica/projects/contract.ts'
import { folderIdentity } from '../project-workspaces/paths.ts'

import { cancelClone, cloneStates, startClone } from './project-clone/clone.ts'
import { CLONE_GENERIC_ERROR, runRepoClone } from './project-clone/repo-operation.ts'
import { runProjectFiles } from './project-files.ts'
import { runRepoLink } from './project-repos/operations.ts'
import { LOCAL_GENERIC_ERROR, runLocalStart } from './project-start/operations.ts'
import {
  defaultProjectFolder,
  findPicked,
  holdsAppData,
  pickedState,
  reportedRepos,
  setPicked,
  settleLinks,
  thisComputer,
  tooBroad,
} from './project-folders-core.ts'
import {
  appData,
  device,
  keyFor,
  picked,
  pickFolder,
  projectIdOf,
} from './project-folders-store.ts'

import type { FolderOperation, ThisComputer } from '../../shared/mexerica/project-folders.ts'
import type { LinkOperation } from './project-repos/operations.ts'

type ProjectResponse =
  { ok: true; value: unknown } | { ok: false; status: number; message: string; code?: string }

/** Tells the server how this computer stands; an older server without the route is fine. */
async function report(teamId: string, projectId: string, state: ThisComputer) {
  const account = await agentAccount()
  const send = (named: boolean) =>
    callJson(
      'PUT',
      `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${projectId}/folders/${state.device}`,
      { label: state.label, folder: state.folder, repos: reportedRepos(state.repos, named) },
      15_000,
      account,
    )

  try {
    // A server from before the names refuses the whole report for one.
    await send(true).catch((error: unknown) => {
      if (error instanceof AtlasHttpError && error.status === 400) return send(false)
      throw error
    })
  } catch {
    // The state is shown here either way; the next look reports it again.
  }
}

type Key = Awaited<ReturnType<typeof keyFor>>

/** The folders linked to the project's repositories, each link put right in the folder it has now. */
async function linksOf(key: Key, root: string | null) {
  const all = picked().read().repos ?? []
  const ofProject = (item: Key) =>
    item.owner === key.owner && item.teamId === key.teamId && item.projectId === key.projectId
  const mine = all.filter(ofProject)

  if (root === null || mine.length === 0) return mine
  const settled = await settleLinks(root, mine)

  if (JSON.stringify(settled) !== JSON.stringify(mine))
    picked().update((data) => {
      data.repos = [...(data.repos ?? []).filter((item) => !ofProject(item)), ...settled]
    })

  return settled
}

async function look(teamId: string, op: { projectId: unknown; folder: unknown; repos: unknown }) {
  const projectId = projectIdOf(op.projectId)
  const key = await keyFor(teamId, projectId)
  const root = await localFolder(teamId, { projectId, folder: op.folder })
  const state = await thisComputer(
    findPicked(picked().read(), key),
    op.folder,
    op.repos,
    device(),
    undefined,
    await linksOf(key, root),
  )

  await report(teamId, projectId, state)

  return state
}

async function choose(teamId: string, op: { projectId: unknown; folder: unknown; repos: unknown }) {
  const key = await keyFor(teamId, projectIdOf(op.projectId))
  const folder = await pickFolder(
    findPicked(picked().read(), key)?.path ?? defaultProjectFolder(op.folder),
  )

  if (folder !== null) {
    const identity = await folderIdentity(folder)

    if (tooBroad(identity.path) || (await holdsAppData(identity.path, appData())))
      throw new Error('Choose a folder for this project only')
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

/** The same, for a task about to start there: the links to the project's repositories are in place. */
async function folderForTask(teamId: string, op: { folder: unknown; projectId?: unknown }) {
  const root = await localFolder(teamId, op)

  if (op.projectId !== undefined)
    await linksOf(await keyFor(teamId, projectIdOf(op.projectId)), root)

  return root
}

/** One repository of a project: the folder the person already has for it, picked or let go. */
async function linkRepo(teamId: string, op: LinkOperation): Promise<ProjectResponse> {
  const account = await agentAccount()
  const { owner } = await keyFor(teamId, projectIdOf(op.projectId))

  return runRepoLink(teamId, op, {
    owner,
    project: async () => {
      const { path: route } = projectRequest(teamId, { kind: 'list' })
      const answer = await callJson<{ projects?: unknown[] }>(
        'GET',
        route,
        undefined,
        15_000,
        account,
      )

      return (
        (answer.projects ?? [])
          .flatMap((item) => parseProject(item) ?? [])
          .find((item) => item.id === op.projectId) ?? null
      )
    },
    appData: appData(),
    localFolder: (target) => localFolder(teamId, target),
    look: (target) => look(teamId, target),
    pick: pickFolder,
    links: {
      read: () => picked().read().repos ?? [],
      write: (repos) =>
        picked().update((data) => {
          data.repos = repos
        }),
    },
  })
}

/** Where a project conversation moving onto this computer works, resolved here; null when it moved. */
export const projectFolderHere = (teamId: string, projectId: string, folder: string) =>
  folderForTask(teamId, { projectId, folder })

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
      const folder = await folderForTask(teamId, op)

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
    case 'locateRepo':
    case 'unlinkRepo':
      return linkRepo(teamId, op)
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
