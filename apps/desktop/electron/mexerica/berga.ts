import { bergaRequest } from '../../src/mexerica/berga/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import type { BergaOperation, BergaResponse } from '../../src/mexerica/berga/contract.ts'

/**
 * One BERGA operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server) and 409 (no computer).
 */
export async function runBerga(teamId: string, op: BergaOperation): Promise<BergaResponse> {
  try {
    const { method, path, body } = bergaRequest(teamId, op)
    const account = await agentAccount()
    const timeout = op.kind === 'autopilotDiagnose' ? 60_000 : 30_000

    return { ok: true, value: await callJson(method, path, body, timeout, account) }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return {
        ok: false,
        status: error.status,
        ...(error.code ? { code: error.code } : {}),
        message: error.message,
      }

    return { ok: false, status: 0, message: 'Berga unavailable' }
  }
}

export const bergaChannels = {
  'mexerica:berga': (_e: unknown, teamId: string, op: BergaOperation) => runBerga(teamId, op),
}
