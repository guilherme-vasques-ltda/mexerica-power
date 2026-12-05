import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { StorageSizeError } from '../provider'

import type { BotStorageProvider } from '../provider'

const KEY = /^mexerica\/v1(?:\/[A-Za-z0-9_-]{1,128}){4}$/u

/** Files on the server's disk, under the operator's folder or ~/.mexerica/storage. */
export class LocalDiskProvider implements BotStorageProvider {
  readonly kind = 'local' as const

  constructor(private readonly root: string) {}

  private path(key: string): string {
    if (!KEY.test(key)) throw new Error('invalid storage key')

    return join(this.root, ...key.split('/'))
  }

  async write(key: string, body: ReadableStream<Uint8Array>, size: number) {
    const target = this.path(key)
    const folder = join(target, '..')
    const partial = join(folder, `.${randomUUID()}.partial`)
    const hash = createHash('sha256')
    let received = 0

    await mkdir(folder, { recursive: true, mode: 0o700 })
    const counted = Readable.fromWeb(body as never).map((chunk: Uint8Array) => {
      received += chunk.byteLength
      if (received > size) throw new StorageSizeError()
      hash.update(chunk)

      return chunk
    })

    try {
      await pipeline(counted, createWriteStream(partial, { flags: 'wx', mode: 0o600 }))
      if (received !== size) throw new StorageSizeError()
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

  async remove(key: string) {
    await rm(this.path(key), { force: true })
  }
}
