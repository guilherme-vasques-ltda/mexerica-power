// Original clean-room implementation for Mexerica (MEP-898).
import { messageSearchRequest } from '../../shared/mexerica/message-search.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  MessageSearchIpcResponse,
  MessageSearchParams,
  MessageSearchResponse,
} from '../../shared/mexerica/message-search.ts'

export type MessageSearchIpcDeps = {
  getAccount?: typeof agentAccount
  callApi?: typeof callJson<MessageSearchResponse>
}

export async function runMessageSearch(
  teamId: string,
  params: MessageSearchParams,
  deps?: MessageSearchIpcDeps,
): Promise<MessageSearchIpcResponse> {
  try {
    const { method, path } = messageSearchRequest(teamId, params)
    const account = await (deps?.getAccount ?? agentAccount)()
    const value = await (deps?.callApi ?? callJson<MessageSearchResponse>)(
      method,
      path,
      undefined,
      15_000,
      account,
    )

    return { ok: true, value }
  } catch (error) {
    if (error instanceof AtlasHttpError) {
      return { ok: false, status: error.status, message: error.message }
    }

    return { ok: false, status: 0, message: 'Search unavailable' }
  }
}

export const searchChannels = {
  'mexerica:searchMessages': (_e: unknown, teamId: string, params: MessageSearchParams) =>
    runMessageSearch(teamId, params),
}
