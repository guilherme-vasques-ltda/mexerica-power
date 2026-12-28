import { homeRequest } from '../../src/mexerica/home/contract.ts'
import { FOLDER_NOT_FOUND } from '../../src/mexerica/trigger-editor/automationAction.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { withRealFolder } from './automation-folder.ts'
import { failureText } from './failure-text.ts'

import type { HomeOperation, HomeResponse } from '../../src/mexerica/home/contract.ts'

/**
 * One home operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server) and 409 (changed elsewhere).
 */
export async function runHome(teamId: string, asked: HomeOperation): Promise<HomeResponse> {
  try {
    const op = await withRealFolder(asked)

    if (!op) return { ok: false, status: FOLDER_NOT_FOUND, message: 'Folder not found' }
    const { method, path, body } = homeRequest(teamId, op)
    const account = await agentAccount()

    return { ok: true, value: await callJson(method, path, body, 30_000, account) }
  } catch (error) {
    return {
      ok: false,
      status: error instanceof AtlasHttpError ? error.status : 0,
      message: failureText(error, 'Home unavailable'),
    }
  }
}

export const homeChannels = {
  'mexerica:home': (_e: unknown, teamId: string, op: HomeOperation) => runHome(teamId, op),
}
