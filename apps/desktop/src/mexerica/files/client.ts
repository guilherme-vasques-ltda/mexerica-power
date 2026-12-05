import {
  botStorageRequest,
  downloadPath,
  downloadUrl,
  NO_STORAGE,
  parseDeletions,
  parseFileListing,
  parseQuota,
  parseSpaceUsage,
  parseStorageCapabilities,
} from './contract.ts'

import type {
  BotStorageOp,
  DeletionRequest,
  FileListing,
  SpaceUsage,
  StorageCapabilities,
  StorageQuota,
} from './contract.ts'

/** A signed-in JSON request to the server; it throws on any refusal or lost connection. */
export type StorageRequest = (method: string, path: string, body?: unknown) => Promise<unknown>

export type BotStorageResult<K extends BotStorageOp['kind']> = K extends 'list' | 'trashList'
  ? FileListing
  : K extends 'usage'
    ? SpaceUsage
    : K extends 'deletions'
      ? DeletionRequest[]
      : null

/** What the server offers; an old server (404), {} or any failure turns every screen off. */
export async function readStorageCapabilities(
  request: StorageRequest,
): Promise<StorageCapabilities> {
  try {
    return parseStorageCapabilities(await request('GET', '/agent/mexerica-storage/capabilities'))
  } catch {
    return NO_STORAGE
  }
}

/** The person's quota, asked only of a server that announces it; null shows only the total. */
export async function readStorageQuota(
  request: StorageRequest,
  capabilities: StorageCapabilities,
): Promise<StorageQuota | null> {
  if (!capabilities.botStorage || !capabilities.quota) return null
  try {
    return parseQuota(await request('GET', '/agent/mexerica-storage/usage'))
  } catch {
    return null
  }
}

export async function runBotStorage<Op extends BotStorageOp>(
  request: StorageRequest,
  teamId: string | undefined,
  sessionId: string,
  op: Op,
): Promise<BotStorageResult<Op['kind']>> {
  const { method, path, body } = botStorageRequest(sessionId, teamId, op)
  const answer = await request(method, path, body)
  const parsed =
    op.kind === 'list' || op.kind === 'trashList'
      ? parseFileListing(answer)
      : op.kind === 'usage'
        ? parseSpaceUsage(answer)
        : op.kind === 'deletions'
          ? parseDeletions(answer)
          : null

  return parsed as BotStorageResult<Op['kind']>
}

/** The short-lived link the bytes are fetched from, without the person's sign-in. */
export async function botDownloadLink(
  request: StorageRequest,
  teamId: string | undefined,
  sessionId: string,
  fileId: string,
): Promise<string> {
  const url = downloadUrl(await request('GET', downloadPath(sessionId, teamId, fileId)))

  if (!url) throw new Error('The server answered without a download link')

  return url
}
