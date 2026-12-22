// Original clean-room implementation for Mexerica (MEP-898).
import {
  foundFilePath,
  memorySearchPath,
  messageSearchRequest,
} from '../../shared/mexerica/message-search.ts'
import { downloadUrl } from '../../src/mexerica/files/download-url.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { readDownload } from './bot-download.ts'

import type { FileBytesArgs } from '../fileTransfer/read.ts'
import type {
  FoundFile,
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

const FOUND_FILE_BYTES_MAX = 25 * 1024 * 1024

export type FoundFileDeps = SearchIpcDeps<unknown> & {
  readUpload?: (args: FileBytesArgs) => Promise<Uint8Array | null>
  readLink?: typeof readDownload
}

/** The found file's bytes: from its upload while it lasts, then from the copy kept; null when gone. */
export async function readFoundFile(
  teamId: string,
  file: FoundFile,
  deps: FoundFileDeps = {},
): Promise<Uint8Array | null> {
  const path = foundFilePath(teamId, file)
  const readUpload = deps.readUpload ?? (await import('../fileTransfer/download.ts')).readOne
  const upload = await readUpload({
    teamId,
    groupId: file.groupId,
    fileId: file.fileId,
    ...(file.channel ? { channelId: file.sessionId } : {}),
    maxBytes: FOUND_FILE_BYTES_MAX,
  }).catch(() => null)

  if (upload) return upload
  try {
    const account = await (deps.getAccount ?? agentAccount)()
    const answer = await (deps.callApi ?? callJson)('GET', path, undefined, 15_000, account)
    const url = downloadUrl(answer, account.api)

    return url ? await (deps.readLink ?? readDownload)(account, url, FOUND_FILE_BYTES_MAX) : null
  } catch {
    return null
  }
}

export const searchChannels = {
  'mexerica:readFoundFile': (_e: unknown, teamId: string, file: FoundFile) =>
    readFoundFile(teamId, file),
  'mexerica:searchMemories': (_e: unknown, teamId: string, query: string) =>
    runMemorySearch(teamId, query),
  'mexerica:searchMessages': (_e: unknown, teamId: string, params: MessageSearchParams) =>
    runMessageSearch(teamId, params),
}
