import {
  botStorageRequest,
  downloadPath,
  NO_STORAGE,
  parseDeletions,
  parseFileListing,
  parseQuota,
  parseSpaceUsage,
  parseStorageCapabilities,
} from './contract.ts'
import { downloadUrl } from '../../../shared/mexerica/download-url.ts'
import { pageLinkPath, parseHandedPage, parsePageVersions } from '../prototypes/contract.ts'
import { parsePendingUpload, uploadSlotRequest } from './upload.ts'
import { parseMediaRemoval } from './whatsapp-media.ts'

import type {
  BotStorageOp,
  DeletionRequest,
  FileListing,
  SpaceUsage,
  StorageCapabilities,
  StorageQuota,
} from './contract.ts'
import type { HandedPage, PageVersion } from '../prototypes/contract.ts'
import type { UploadRequest } from './upload.ts'
import type { MediaRemoval } from './whatsapp-media.ts'

/** A signed-in JSON request to the server; it throws on any refusal or lost connection. */
export type StorageRequest = (method: string, path: string, body?: unknown) => Promise<unknown>

export type BotStorageResult<K extends BotStorageOp['kind']> = K extends 'list' | 'trashList'
  ? FileListing
  : K extends 'usage'
    ? SpaceUsage
    : K extends 'deletions'
      ? DeletionRequest[]
      : K extends 'removeWhatsappMedia'
        ? MediaRemoval
        : K extends 'pageVersions'
          ? PageVersion[]
          : K extends 'handPage'
            ? HandedPage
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
          : op.kind === 'removeWhatsappMedia'
            ? parseMediaRemoval(answer)
            : op.kind === 'pageVersions'
              ? parsePageVersions(answer)
              : op.kind === 'handPage'
                ? parseHandedPage(answer)
                : null

  return parsed as BotStorageResult<Op['kind']>
}

/** The short-lived link the bytes are fetched from, without the person's sign-in. */
export async function botDownloadLink(
  request: StorageRequest,
  server: string,
  teamId: string | undefined,
  sessionId: string,
  fileId: string,
): Promise<string> {
  const url = downloadUrl(await request('GET', downloadPath(sessionId, teamId, fileId)), server)

  if (!url) throw new Error('The server answered without a download link')

  return url
}

/** The link of a few minutes that shows one version of a Bot's page in a browser. */
export async function botPageLink(
  request: StorageRequest,
  server: string,
  teamId: string | undefined,
  sessionId: string,
  artifactId: string,
  version: number,
  fileId?: string,
): Promise<string> {
  const path = pageLinkPath(sessionId, teamId, artifactId, version, fileId)
  const url = downloadUrl(await request('GET', path), server)

  if (!url) throw new Error('The server answered without a page link')

  return url
}

/** A slot for one file in a Bot's folder, and the server's own signed link its bytes go to. */
export async function openUploadSlot(
  request: StorageRequest,
  server: string,
  teamId: string | undefined,
  sessionId: string,
  file: UploadRequest,
): Promise<{ name: string; url: string }> {
  const { method, path, body } = uploadSlotRequest(sessionId, teamId, file)
  const pending = parsePendingUpload(await request(method, path, body))
  const url = pending && downloadUrl(pending.upload, server)

  if (!pending || !url) throw new Error('The server answered without an upload link')

  return { name: pending.file.name, url }
}

/** The bytes of a download link; a redirect is refused, so the link checked is the one fetched. */
export async function fetchDownload(url: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, { redirect: 'error', signal })

  if (!response.ok || !response.body) throw new Error('Could not download the file')

  return response
}
