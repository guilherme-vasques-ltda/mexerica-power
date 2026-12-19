import { areaRequest, isAreaOperation } from '../../src/mexerica/projects/area-contract.ts'
import { projectRequest } from '../../src/mexerica/projects/contract.ts'
import { isFolderOperation } from '../../src/mexerica/projects/folders-contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { runFolders } from './project-folders.ts'
import { defaultProjectFolder } from './project-folders-core.ts'
import { privateOperation } from './project-notes/private-notes.ts'

import type { ProjectOperation, ProjectResponse } from '../../src/mexerica/projects/contract.ts'

/** Where a project's default folder is on this computer: under its home, never anywhere else. */
export const localProjectFolder = defaultProjectFolder

/**
 * One project operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server), 403 and 409.
 */
export async function runProjects(teamId: string, op: ProjectOperation): Promise<ProjectResponse> {
  try {
    if (isFolderOperation(op)) return await runFolders(teamId, op)
    const own = await privateOperation(teamId, op)

    if (own) return own
    const {
      method,
      path: route,
      body,
    } = isAreaOperation(op) ? areaRequest(teamId, op) : projectRequest(teamId, op)
    const account = await agentAccount()

    return { ok: true, value: await callJson(method, route, body, 30_000, account) }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return { ok: false, status: error.status, message: error.message }
    // A refusal main or the Vault wrote for the person (no device, key elsewhere, changed key).
    if (error instanceof Error && atlasErrorInfo(error).code)
      return { ok: false, status: 0, message: error.message }

    return { ok: false, status: 0, message: 'Projects unavailable' }
  }
}

export const projectChannels = {
  'mexerica:projects': (_e: unknown, teamId: string, op: ProjectOperation) =>
    runProjects(teamId, op),
}
