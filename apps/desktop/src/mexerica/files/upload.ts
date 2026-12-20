// "Upload file" (MEP-1270): the server opens a slot for the file in the open folder and signs a
// short link its bytes go to. Only a PUT link is taken, and only the app server's (download-url.ts).
import { botStoragePath, parseFile } from './contract.ts'

import type { StoredFile } from './contract.ts'

export type UploadRequest = { folder: string; name: string; size: number; contentType: string }

/** A file the server is waiting for, and the signed link its bytes go to. */
export type PendingUpload = { file: StoredFile; upload: unknown }

/** The request that opens the slot, in a Bot's space with its team as a query. */
export function uploadSlotRequest(
  sessionId: string,
  teamId: string | undefined,
  file: UploadRequest,
) {
  return {
    method: 'POST' as const,
    path: botStoragePath(sessionId, 'files', { teamId }),
    body: { folder: file.folder, name: file.name, size: file.size, contentType: file.contentType },
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parsePendingUpload(raw: unknown): PendingUpload | null {
  const file = isObject(raw) ? parseFile(raw.file) : null

  return file && isObject(raw) && isObject(raw.upload) && raw.upload.method === 'PUT'
    ? { file, upload: raw.upload }
    : null
}
