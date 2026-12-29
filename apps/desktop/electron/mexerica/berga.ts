import { bergaRequest } from '../../src/mexerica/berga/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { AccountChangedError } from '../auth-session.ts'
import { activeLocaleCode } from '../main/i18n.ts'

import { clockSettings } from './clock-format.ts'
import { failureText } from './failure-text.ts'

import type { BergaOperation, BergaResponse } from '../../src/mexerica/berga/contract.ts'

/** The server writes the notices, so it is told the app's language and how the app shows times. */
async function briefView(): Promise<string> {
  const { format, system } = await clockSettings()
  const systemClock = system === 'h12' ? '12h' : '24h'

  return new URLSearchParams({
    lang: activeLocaleCode(),
    clock: format === 'system' ? systemClock : format,
  }).toString()
}

/**
 * One BERGA operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server) and 409 (no computer).
 */
export async function runBerga(teamId: string, op: BergaOperation): Promise<BergaResponse> {
  try {
    const { method, path, body } = bergaRequest(teamId, op)
    const account = await agentAccount()

    if (op.kind === 'council' && (!account.userId || op.userId !== account.userId))
      throw new AccountChangedError()
    const route = path.endsWith('/berga/brief') ? `${path}?${await briefView()}` : path
    const timeout = op.kind === 'autopilotDiagnose' ? 60_000 : 30_000

    return { ok: true, value: await callJson(method, route, body, timeout, account) }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return {
        ok: false,
        status: error.status,
        ...(error.code ? { code: error.code } : {}),
        message: failureText(error, 'Berga unavailable'),
      }

    return { ok: false, status: 0, message: failureText(error, 'Berga unavailable') }
  }
}

export const bergaChannels = {
  'mexerica:berga': (_e: unknown, teamId: string, op: BergaOperation) => runBerga(teamId, op),
}
