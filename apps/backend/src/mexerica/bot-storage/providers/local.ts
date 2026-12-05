import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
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
      // A fenced partial is a folder, and it stays; bytes that could not go are not a size error.
      await rm(partial, { force: true }).catch(async (failure: unknown) => {
        if (!(await isFolder(partial))) throw failure
      })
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
   * Removes the object while its writer may still have a disk write scheduled. The partial's name
   * and the file's own become folders that stay, the file's with one inside: a scheduled write
   * cannot open the partial again, bytes already open have no name left to land under, and no
   * late publish can move anything onto the file's name.
   */
  async removeFenced(key: string) {
    const target = this.path(key)
    const partial = this.partial(target)

    await mkdir(join(target, '..'), { recursive: true, mode: 0o700 })
    for (let tries = 0; tries < 5; tries++) {
      await fence(partial)
      await fence(target, 'fence')
      if ((await isFolder(partial)) && (await isFolder(join(target, 'fence')))) return
    }
    throw new Error('could not fence the file')
  }

  /**
   * Bytes on their way in that no writer can still own. A write the process had already scheduled
   * can land after the last removal of its file and outlive its record; a writer stops at its
   * deadline, so a partial untouched since `before` is one of those, record or not.
   */
  async dropAbandonedPartials(before: Date): Promise<number> {
    const unread: unknown[] = []
    let dropped = 0
    const failed =
      <T>(instead: T) =>
      (error: unknown): T => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') unread.push(error)

        return instead
      }
    // What cannot be read or removed is reported once the rest is looked at; what is gone is fine.
    const walk = async (folder: string): Promise<void> => {
      const entries = await readdir(folder, { withFileTypes: true }).catch(failed([]))

      for (const entry of entries) {
        const path = join(folder, entry.name)

        if (entry.isDirectory()) await walk(path)
        if (!entry.isFile() || !PARTIAL.test(entry.name)) continue
        const info = await stat(path).catch(failed(null))

        if (!info || info.mtimeMs >= before.getTime()) continue
        if (await rm(path).then(() => true, failed(false))) dropped++
      }
    }

    await walk(join(this.root, 'mexerica', 'v1'))
    if (unread.length > 0)
      throw new AggregateError(unread, 'some partial files could not be read or removed')

    return dropped
  }
}

const isFolder = async (path: string) => (await lstat(path).catch(() => null))?.isDirectory()

const made = (path: string) =>
  mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error
  })

/** Puts a folder where a write or a publish would land, so neither can. */
async function fence(path: string, inside?: string) {
  if (!(await isFolder(path))) {
    await rm(path, { force: true })
    await made(path)
  }
  if (inside) await made(join(path, inside))
}
