import { fileURLToPath } from 'node:url'

import { ReaderStopped, readLimited } from '../search/limited-process'

import { ZIP_LIMITS } from './zip-limits'

import type { ZipContents } from './zip-limits'

// JSON escapes a character into six at most.
const maxAnswerBytes = (chars: number) =>
  (chars + ZIP_LIMITS.listed * (ZIP_LIMITS.nameChars + 100)) * 6 + 1024
const WORKER = fileURLToPath(new URL('./zip-worker.ts', import.meta.url))

/**
 * A ZIP's files and the text of those that have it; null when it is not a ZIP that can be listed.
 * When the reader stops, only the list is given, or it throws if `listOnStop` is false.
 */
export async function readZip(
  bytes: Uint8Array,
  signal?: AbortSignal,
  {
    chars,
    fileChars,
    listOnStop = true,
  }: { chars: number; fileChars: number; listOnStop?: boolean } = ZIP_LIMITS,
): Promise<ZipContents | null> {
  if (bytes.byteLength > ZIP_LIMITS.bytes) return null
  const run = (files: number) =>
    readLimited<ZipContents | null>(
      WORKER,
      [files, chars, fileChars],
      bytes,
      ZIP_LIMITS,
      maxAnswerBytes(chars),
      signal,
    )

  try {
    return await run(ZIP_LIMITS.read)
  } catch (error) {
    if (!listOnStop || !(error instanceof ReaderStopped)) throw error
    if (signal?.aborted) return null

    // One file inside can end the process; the list is still worth having.
    return await run(0)
  }
}
