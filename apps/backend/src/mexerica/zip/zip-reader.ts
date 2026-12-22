import { fileURLToPath } from 'node:url'

import { readLimited } from '../search/limited-process'

import { ZIP_LIMITS } from './zip-limits'

import type { ZipContents } from './zip-limits'

// JSON escapes a character into six at most.
const MAX_ANSWER_BYTES =
  (ZIP_LIMITS.chars + ZIP_LIMITS.listed * (ZIP_LIMITS.nameChars + 100)) * 6 + 1024
const WORKER = fileURLToPath(new URL('./zip-worker.ts', import.meta.url))

/** A ZIP's files and the text of those that have it; null when it is not a ZIP that can be listed. */
export async function readZip(
  bytes: Uint8Array,
  chars: number = ZIP_LIMITS.chars,
  signal?: AbortSignal,
): Promise<ZipContents | null> {
  if (bytes.byteLength > ZIP_LIMITS.bytes) return null
  const run = (files: number) =>
    readLimited<ZipContents>(WORKER, [files, chars], bytes, ZIP_LIMITS, MAX_ANSWER_BYTES, signal)
  const found = await run(ZIP_LIMITS.read)

  // One file inside can end the process; the list is still worth having.
  return found ?? (signal?.aborted ? null : await run(0))
}
