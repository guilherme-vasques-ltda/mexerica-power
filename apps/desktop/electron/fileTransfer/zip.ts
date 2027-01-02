// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createWriteStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'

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
// A file deleted since it was listed is left out; returns how many went in.
export async function zipEntriesToFile(
  entries: LocalEntry[],
  dest: string,
  signal?: AbortSignal,
  maxBytes = 100 * 1024 * 1024,
): Promise<number> {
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
  const stopped = new AbortController()
  const written = pipeline(archive, limit, createWriteStream(dest), { signal })
  let packed = 0

  // Nothing reads the open file once the archive has failed, so it is let go here.
  written.catch((error: unknown) => stopped.abort(error))

  try {
    // One file at a time, opened by us: the archive would check them all first and read them later.
    for (const e of entries) {
      const file = await open(e.path).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      })

      if (!file) continue
      const stats = await file.stat()
      const reading = file.createReadStream({ signal: stopped.signal })

      archive.append(reading, { name: e.relPath, stats })
      await finished(reading)
      packed += 1
    }
    if (!packed) throw new Error('No files to upload')
    await Promise.all([written, archive.finalize()])

    return packed
  } catch (error) {
    const cause: unknown = stopped.signal.aborted ? stopped.signal.reason : error

    // An abort alone never ends an archive nothing has read from.
    archive.abort()
    archive.destroy()
    await written.catch(() => {})
    throw cause
  }
}
