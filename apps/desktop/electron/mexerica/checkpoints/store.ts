// The copies, by content (MEP-1305): `blobs/<aa>/<sha256>` under one folder's vault. A copy is
// read once through a descriptor that refuses a link, written to a temporary file, hashed from
// the bytes written and only then renamed into place. A copy cut short never takes a name, and
// reading checks the hash again, so no `fsync` per copy is needed.
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'

import { hashPattern } from '../../project-workspaces/paths.ts'

import { statSame } from './diff.ts'

import type { Stats } from 'node:fs'

const NOFOLLOW = constants.O_NOFOLLOW ?? 0
const CHUNK = 256 * 1024

export const blobPath = (vault: string, hash: string) => {
  if (!hashPattern.test(hash)) throw new Error('Invalid copy')

  return path.join(vault, 'blobs', hash.slice(0, 2), hash)
}

export async function privateDir(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
}

export type Copied =
  | { hash: string; size: number; written: number }
  | { skip: 'too_big' | 'hardlink' | 'link_or_special' | 'no_permission' | 'no_copy' }

const exists = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  )

/** Asked once the file is open and again once it is read: is it still the file the scan saw? */
export type Guard = (opened: Stats) => Promise<boolean>

/** Copies one regular file of `size` at most into the vault, unless its content is there already. */
export async function copyIn(
  vault: string,
  file: string,
  maxBytes: number,
  guard: Guard = () => Promise.resolve(true),
): Promise<Copied> {
  let source: Awaited<ReturnType<typeof open>>

  try {
    source = await open(file, constants.O_RDONLY | NOFOLLOW)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code

    return { skip: code === 'ELOOP' || code === 'EISDIR' ? 'link_or_special' : 'no_permission' }
  }
  const tmpDir = path.join(vault, 'tmp')
  const tmp = path.join(tmpDir, randomUUID())

  try {
    const info = await source.stat()

    if (!info.isFile()) return { skip: 'link_or_special' }
    if (info.nlink > 1) return { skip: 'hardlink' }
    if (info.size > maxBytes) return { skip: 'too_big' }
    if (!(await guard(info))) return { skip: 'link_or_special' }
    await privateDir(tmpDir)
    const target = await open(tmp, 'wx', 0o600)
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(CHUNK)
    let size = 0

    try {
      for (;;) {
        const { bytesRead } = await source.read(buffer, 0, CHUNK, null)

        if (bytesRead === 0) break
        size += bytesRead
        if (size > maxBytes) return { skip: 'too_big' }
        const chunk = buffer.subarray(0, bytesRead)

        await target.write(chunk)
        hash.update(chunk)
      }
    } finally {
      await target.close()
    }
    const after = await source.stat()

    if (!(await guard(after))) return { skip: 'link_or_special' }
    // Written while it was read: these bytes may be half of one version and half of another.
    if (!statSame(info, after)) return { skip: 'no_copy' }
    const digest = hash.digest('hex')
    const blob = blobPath(vault, digest)

    if (await exists(blob)) return { hash: digest, size, written: 0 }
    await privateDir(path.dirname(blob))
    await rename(tmp, blob)

    return { hash: digest, size, written: size }
  } finally {
    await source.close()
    await rm(tmp, { force: true })
  }
}

export const hasBlob = (vault: string, hash: string) => exists(blobPath(vault, hash))

/** The names of every copy in the vault now. */
export async function listBlobs(vault: string) {
  const list = (dir: string) => readdir(dir).catch(() => [] as string[])
  const blobs = path.join(vault, 'blobs')
  const prefixes = await list(blobs)

  return new Set(
    (await Promise.all(prefixes.map((prefix) => list(path.join(blobs, prefix))))).flat(),
  )
}

/** A copy's bytes, refused when they no longer hash to its name. */
export async function readBlob(vault: string, hash: string, maxBytes: number): Promise<Buffer> {
  const file = blobPath(vault, hash)
  const handle = await open(file, constants.O_RDONLY | NOFOLLOW).catch(() => {
    throw new Error('Missing copy')
  })

  try {
    const info = await handle.stat()

    if (!info.isFile()) throw new Error('Invalid copy')
    if (info.size > maxBytes) throw new Error('Too big')
    const data = await handle.readFile()

    if (data.length > maxBytes) throw new Error('Too big')
    if (createHash('sha256').update(data).digest('hex') !== hash) throw new Error('Damaged copy')

    return data
  } finally {
    await handle.close()
  }
}
