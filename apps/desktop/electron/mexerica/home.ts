import { homeRequest } from '../../src/mexerica/home/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import type { HomeOperation, HomeResponse } from '../../src/mexerica/home/contract.ts'

/**
 * One home operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server) and 409 (changed elsewhere).
 */
export async function runHome(teamId: string, op: HomeOperation): Promise<HomeResponse> {
  try {
    const { method, path, body } = homeRequest(teamId, op)
    const account = await agentAccount()

    return { ok: true, value: await callJson(method, path, body, 30_000, account) }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return { ok: false, status: error.status, message: error.message }

    return { ok: false, status: 0, message: 'Home unavailable' }
  }
}

export const homeChannels = {
  'mexerica:home': (_e: unknown, teamId: string, op: HomeOperation) => runHome(teamId, op),
}
