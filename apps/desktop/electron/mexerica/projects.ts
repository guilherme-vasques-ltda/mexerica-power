import os from 'node:os'
import path from 'node:path'

import { areaRequest, isAreaOperation } from '../../src/mexerica/projects/area-contract.ts'
import {
  deliverablesRequest,
  isDeliverablesOperation,
} from '../../src/mexerica/projects-area/deliverables/contract.ts'
import { PROJECT_FOLDER, projectRequest } from '../../src/mexerica/projects/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { privateOperation } from './project-notes/private-notes.ts'

import type { ProjectOperation, ProjectResponse } from '../../src/mexerica/projects/contract.ts'

/** Where a project's folder is on this computer: under its home, never anywhere else. */
export function localProjectFolder(folder: unknown, home = os.homedir()): string {
  if (typeof folder !== 'string' || !PROJECT_FOLDER.test(folder)) throw new Error('Invalid folder')

  return path.join(home, ...folder.split('/'))
}

/**
 * One project operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server), 403 and 409.
 */
export async function runProjects(teamId: string, op: ProjectOperation): Promise<ProjectResponse> {
  try {
    if ((op as ProjectOperation | null)?.kind === 'localFolder')
      return { ok: true, value: localProjectFolder((op as { folder: unknown }).folder) }
    const own = await privateOperation(teamId, op)

    if (own) return own
    let request

    if (isDeliverablesOperation(op)) request = deliverablesRequest(teamId, op)
    else if (isAreaOperation(op)) request = areaRequest(teamId, op)
    else request = projectRequest(teamId, op)
    const { method, path: route, body } = request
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
