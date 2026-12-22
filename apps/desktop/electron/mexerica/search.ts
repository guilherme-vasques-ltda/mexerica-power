// Original clean-room implementation for Mexerica (MEP-898).
import { memorySearchPath, messageSearchRequest } from '../../shared/mexerica/message-search.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  MemorySearchIpcResponse,
  MemorySearchResponse,
  MessageSearchIpcResponse,
  MessageSearchParams,
  MessageSearchResponse,
} from '../../shared/mexerica/message-search.ts'

export type SearchIpcDeps<T> = {
  getAccount?: typeof agentAccount
  callApi?: typeof callJson<T>
}
export type MessageSearchIpcDeps = SearchIpcDeps<MessageSearchResponse>

/** The status comes back as data: 404 is a server older than the search. */
function failure(error: unknown) {
  if (error instanceof AtlasHttpError)
    return { ok: false as const, status: error.status, message: error.message }

  return { ok: false as const, status: 0, message: 'Search unavailable' }
}

export async function runMemorySearch(
  teamId: string,
  query: string,
  deps?: SearchIpcDeps<MemorySearchResponse>,
): Promise<MemorySearchIpcResponse> {
  try {
    const path = memorySearchPath(teamId, query)
    const account = await (deps?.getAccount ?? agentAccount)()
    const call = deps?.callApi ?? callJson<MemorySearchResponse>

    return { ok: true, value: await call('GET', path, undefined, 15_000, account) }
  } catch (error) {
    return failure(error)
  }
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
    return failure(error)
  }
}

export const searchChannels = {
  'mexerica:searchMemories': (_e: unknown, teamId: string, query: string) =>
    runMemorySearch(teamId, query),
  'mexerica:searchMessages': (_e: unknown, teamId: string, params: MessageSearchParams) =>
    runMessageSearch(teamId, params),
}
