// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createReadStream } from 'node:fs'

import type { LocalEntry } from './types.ts'

export type UploadProgress = {
  signal?: AbortSignal
  progress?: (value: number) => void
}

export async function putWithProgress(
  entry: Pick<LocalEntry, 'path' | 'size' | 'contentType'>,
  uploadUrl: string,
  { signal, progress }: UploadProgress,
  send = fetch,
) {
  signal?.throwIfAborted()
  const file = createReadStream(entry.path, { signal })
  let bytes = 0
  let last = -1
  const body = async function* () {
    for await (const chunk of file) {
      const data = chunk as Buffer

      bytes += data.byteLength
      if (bytes > entry.size) throw new Error('The selected file changed')
      yield data
      const next = Math.floor((bytes / entry.size) * 100)

      if (next > last) {
        last = next
        progress?.(next)
      }
    }
    if (bytes !== entry.size) throw new Error('The selected file changed')
    if (entry.size === 0) progress?.(100)
  }
  const init = {
    method: 'PUT',
    // Chromium sets the signed Content-Length from the body. Supplying it is rejected.
    headers: entry.contentType ? { 'Content-Type': entry.contentType } : undefined,
    signal,
    body: entry.size === 0 ? new Uint8Array() : body(),
    duplex: 'half',
    redirect: 'error',
  } as RequestInit

  try {
    const response = await send(uploadUrl, init)

    await response.body?.cancel().catch(() => {})
    signal?.throwIfAborted()
    if (!response.ok || bytes !== entry.size) throw new Error('Upload was not confirmed')
    if (entry.size === 0) progress?.(100)
  } finally {
    file.destroy()
  }
}
