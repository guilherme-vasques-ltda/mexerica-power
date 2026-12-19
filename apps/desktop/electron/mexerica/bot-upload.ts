// "Upload file" on a Bot's files (MEP-1270): the person picks a file on this computer, the server
// opens a slot for it and signs a short link, and the bytes stream to that link from disk, all as the
// account signed in when the upload was asked for. Only the app server's ticket route is taken.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { Readable } from 'node:stream'

import { downloadUrl } from '../../src/mexerica/files/download-url.ts'
import { parsePendingUpload, uploadSlotRequest } from '../../src/mexerica/files/upload.ts'
import { accountFailure, accountSignal, stillCurrent } from '../account-request.ts'
import { AtlasHttpError } from '../agent/http.ts'

import type { StorageRequest } from '../../src/mexerica/files/client.ts'
import type { SignedIn } from '../account-request.ts'

const UPLOAD_TIMEOUT_MS = 30 * 60_000

const TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

/** The type a file is sent with, from its extension; anything unknown goes as plain bytes. */
export const contentTypeOf = (path: string) =>
  TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'

/** The server's refusal of the bytes, as the same error a JSON request throws. */
async function refusal(response: Response): Promise<never> {
  let message = `HTTP ${String(response.status)}`
  let code: string | undefined

  try {
    const body = (await response.json()) as { error?: { message?: string; code?: string } }

    message = body.error?.message ?? message
    code = body.error?.code
  } catch {
    // The status alone says it failed.
  }
  throw new AtlasHttpError(message, response.status, code)
}

/** Sends one file from disk into `folder` of the Bot's space; answers the name it was saved as. */
export async function uploadBotFile(
  account: SignedIn,
  request: StorageRequest,
  teamId: string | undefined,
  sessionId: string,
  folder: string,
  path: string,
  timeoutMs = UPLOAD_TIMEOUT_MS,
): Promise<string> {
  const { size } = await stat(path)
  const slot = uploadSlotRequest(sessionId, teamId, {
    folder,
    name: basename(path),
    size,
    contentType: contentTypeOf(path),
  })
  const pending = parsePendingUpload(await request(slot.method, slot.path, slot.body))
  const url = pending && downloadUrl(pending.upload, account.api)

  if (!pending || !url) throw new Error('The server answered without an upload link')
  const signal = accountSignal(account, timeoutMs)

  try {
    stillCurrent(account)
    const response = await fetch(url, {
      method: 'PUT',
      body: Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>,
      headers: { 'content-length': String(size), 'content-type': contentTypeOf(path) },
      redirect: 'error',
      signal,
      duplex: 'half',
    } as RequestInit)

    if (!response.ok) await refusal(response)
    stillCurrent(account)
  } catch (error) {
    throw accountFailure(account, error)
  }

  return pending.file.name
}
