// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createWriteStream } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import type { LocalEntry } from './types'

// fetch().body is a web ReadableStream; Node's pipeline/archiver want a Node
// Readable. (cast: undici's web stream type vs the global lib.dom one.)
export function toNodeStream(body: ReadableStream<Uint8Array>): Readable {
  return Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0])
}

// Normalize a backend/agent-provided relPath to a safe relative zip entry name:
// drop Windows drive letters, leading slashes, and any `.`/`..` segments so the
// produced archive can't become a zip-slip payload when the user extracts it.
export function safeZipEntryName(rel: string, fallback: string): string {
  const raw = (rel || fallback).replace(/\\/g, '/').replace(/^[a-zA-Z]:/, '')
  const parts = raw.split('/').filter((seg) => seg && seg !== '.' && seg !== '..')

  return parts.join('/') || fallback.replace(/[\\/]+/g, '_') || 'file'
}

// Zip the collected entries into a temp file, preserving relPath structure and
// UTF-8 filename flags (cross-platform). Used for the folder / multi-file path.
export async function zipEntriesToFile(
  entries: LocalEntry[],
  dest: string,
  signal?: AbortSignal,
  maxBytes = 100 * 1024 * 1024,
): Promise<void> {
  signal?.throwIfAborted()
  const { ZipArchive } = await import('archiver')
  const archive = new ZipArchive({ zlib: { level: 6 } })
  let size = 0
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length
      if (size > maxBytes) return done(new Error('File too large'))
      done(null, chunk)
    },
  })

  archive.on('warning', (error) => archive.destroy(error))
  for (const e of entries) archive.file(e.path, { name: e.relPath })
  const finished = pipeline(archive, limit, createWriteStream(dest), { signal })

  try {
    await Promise.all([finished, archive.finalize()])
  } catch (error) {
    archive.abort()
    await finished.catch(() => {})
    throw error
  }
}
