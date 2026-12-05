import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { StorageSizeError } from '../provider'

import type { BotStorageProvider } from '../provider'

const KEY = /^mexerica\/v1(?:\/[A-Za-z0-9_-]{1,128}){4}$/u
const PARTIAL = /^\.[A-Za-z0-9_-]{1,128}\.partial$/u

/** Files on the server's disk, under the operator's folder or ~/.mexerica/storage. */
export class LocalDiskProvider implements BotStorageProvider {
  readonly kind = 'local' as const

  constructor(private readonly root: string) {}

  private path(key: string): string {
    if (!KEY.test(key)) throw new Error('invalid storage key')

    return join(this.root, ...key.split('/'))
  }

  async write(key: string, body: ReadableStream<Uint8Array>, size: number, signal?: AbortSignal) {
    const target = this.path(key)
    const folder = join(target, '..')
    const partial = this.partial(target)
    const hash = createHash('sha256')
    let received = 0

    signal?.throwIfAborted()
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const counted = Readable.fromWeb(body as never).map((chunk: Uint8Array) => {
      received += chunk.byteLength
      if (received > size) throw new StorageSizeError()
      hash.update(chunk)

      return chunk
    })

    try {
      await pipeline(counted, createWriteStream(partial, { flags: 'w', mode: 0o600 }), { signal })
      if (received !== size) throw new StorageSizeError()
      signal?.throwIfAborted()
      await rename(partial, target)
    } catch (error) {
      await rm(partial, { force: true })
      throw error
    }

    return { sha256: hash.digest('hex') }
  }

  async read(key: string) {
    const path = this.path(key)
    const info = await stat(path).catch(() => null)

    if (!info?.isFile()) return null

    return { body: Bun.file(path).stream(), size: info.size }
  }

  /** Bytes still on their way in, named after the file so a writer that died leaves them findable. */
  private partial(target: string): string {
    return join(target, '..', `.${basename(target)}.partial`)
  }

  async remove(key: string) {
    const target = this.path(key)

    await rm(target, { force: true })
    await rm(this.partial(target), { force: true })
  }

  /**
   * Bytes on their way in that no writer can still own. A write the process had already scheduled
   * can land after the last removal of its file and outlive its record; a writer stops at its
   * deadline, so a partial untouched since `before` is one of those, record or not.
   */
  async dropAbandonedPartials(before: Date): Promise<number> {
    const entries = await readdir(join(this.root, 'mexerica', 'v1'), {
      recursive: true,
      withFileTypes: true,
    }).catch(() => [])
    let dropped = 0

    for (const entry of entries) {
      if (!entry.isFile() || !PARTIAL.test(entry.name)) continue
      const path = join(entry.parentPath, entry.name)
      const info = await stat(path).catch(() => null)

      if (!info || info.mtimeMs >= before.getTime()) continue
      await rm(path, { force: true })
      dropped++
    }

    return dropped
  }
}
