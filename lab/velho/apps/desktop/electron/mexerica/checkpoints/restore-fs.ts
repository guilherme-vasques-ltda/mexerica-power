// Checks and writes for putting a file back (MEP-1305): the folders above it, the file as it is
// now through one descriptor, and a new file written only where nothing is.
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

import { controls, folderIdentity } from '../../project-workspaces/paths.ts'

import { LIMITS } from './limits.ts'
import { sameNode } from './same-file.ts'
import { readBlob } from './store.ts'

import type { UndoReason } from '../../../shared/mexerica/turn-undo-screen.ts'
import type { Seen } from './same-file.ts'
import type { CheckpointRecord, Folder } from './types.ts'

const NOFOLLOW = constants.O_NOFOLLOW ?? 0
const CREATE = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW

/** A folder changed under the undo: the batch stops. */
export class Stop extends Error {}

const ERRORS: Record<string, UndoReason> = {
  EACCES: 'no_permission',
  EPERM: 'no_permission',
  EROFS: 'no_permission',
  ENOSPC: 'disk_full',
  EDQUOT: 'disk_full',
  EBUSY: 'in_use',
  ETXTBSY: 'in_use',
  EEXIST: 'path_taken',
}

export const reasonOf = (error: unknown): UndoReason =>
  ERRORS[(error as NodeJS.ErrnoException).code ?? ''] ?? 'no_permission'

export const validRel = (rel: string) =>
  typeof rel === 'string' &&
  rel.length > 0 &&
  rel.length <= 4096 &&
  !controls.test(rel) &&
  !rel.includes('\\') &&
  !path.isAbsolute(rel) &&
  rel.split('/').every((part) => part && part !== '.' && part !== '..')

/** The folder is the one the round ran in: same path, same identity, not a link. */
export async function sameFolder(folder: Folder) {
  try {
    const now = await folderIdentity(folder.root)

    return now.path === folder.root && now.identity === folder.identity
  } catch {
    return false
  }
}

export type Chain = { abs: string; seen: Seen | null }[]

/**
 * Every folder above the file, from the root down. Each is a folder, not a link, and the one the
 * round saw when it saw it; one that is missing is allowed only where `create` may make it.
 */
export async function parentChain(
  folder: Folder,
  record: CheckpointRecord,
  rel: string,
  create: boolean,
): Promise<Chain | UndoReason> {
  const parts = rel.split('/').slice(0, -1)
  const chain: Chain = []

  for (let depth = 1; depth <= parts.length; depth += 1) {
    const prefix = parts.slice(0, depth).join('/')
    const abs = path.join(folder.root, ...parts.slice(0, depth))
    const now = await lstat(abs).catch(() => null)

    if (!now) {
      if (!create) return 'folder_changed'
      chain.push({ abs, seen: null })
      continue
    }
    const kept = record.dirs[prefix]

    if (!now.isDirectory() || (kept && !sameNode(kept, now))) return 'folder_changed'
    chain.push({ abs, seen: { dev: now.dev, ino: now.ino } })
  }

  return chain
}

/** The folders above are still the ones checked, and the parent resolves to itself. */
export async function chainHolds(folder: Folder, chain: Chain, parent: string) {
  for (const { abs, seen } of chain) {
    const now = await lstat(abs).catch(() => null)

    if (!seen || !now?.isDirectory() || !sameNode(seen, now)) return false
  }

  return (await realpath(parent).catch(() => '')) === parent && (await sameFolder(folder))
}

/** Makes the folders the file needs, one at a time, none of them through a link. */
export async function makeParents(chain: Chain) {
  for (const link of chain) {
    if (link.seen) continue
    await mkdir(link.abs).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
    const now = await lstat(link.abs)

    if (!now.isDirectory()) throw new Stop()
    link.seen = { dev: now.dev, ino: now.ino }
  }
}

type Current =
  | { absent: true }
  | { absent: false; hash: string; dev: number; ino: number; size: number; mtimeMs: number }
  | { reason: UndoReason }

/** The file as it is now, opened without following a link, hashed and stat-ed by one descriptor. */
export async function readCurrent(abs: string): Promise<Current> {
  let handle: Awaited<ReturnType<typeof open>>

  try {
    handle = await open(abs, constants.O_RDONLY | NOFOLLOW)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code

    if (code === 'ENOENT') return { absent: true }
    if (code === 'ELOOP' || code === 'EISDIR') return { reason: 'changed_outside' }

    return { reason: reasonOf(error) }
  }
  try {
    const info = await handle.stat()

    if (!info.isFile()) return { reason: 'changed_outside' }
    if (info.nlink !== 1) return { reason: 'hardlink' }
    if (info.size > LIMITS.fileBytes) return { reason: 'changed_outside' }
    const data = await handle.readFile()

    return {
      absent: false,
      hash: createHash('sha256').update(data).digest('hex'),
      dev: info.dev,
      ino: info.ino,
      size: info.size,
      mtimeMs: info.mtimeMs,
    }
  } catch (error) {
    return { reason: reasonOf(error) }
  } finally {
    await handle.close()
  }
}

/** The file is still the one read before: same node, and the same content read again now. */
export async function stillSame(abs: string, seen: { hash: string; dev: number; ino: number }) {
  const again = await readCurrent(abs)

  return 'hash' in again && again.hash === seen.hash && sameNode(again, seen)
}

/** Takes back a file this undo wrote once the folders above it turn out to have changed. */
export async function takeBack(abs: string, made: Seen) {
  const there = await lstat(abs).catch(() => null)

  if (there && sameNode(there, made)) await rm(abs, { force: true }).catch(() => {})
}

export async function source(vault: string, hash: string): Promise<Buffer | UndoReason> {
  try {
    return await readBlob(vault, hash, LIMITS.fileBytes)
  } catch (error) {
    return (error as Error).message === 'Missing copy' ? 'expired' : 'copy_damaged'
  }
}

/** Writes a new file only where nothing is, with the round's permissions, synced to disk. */
export async function writeNew(file: string, data: Buffer, mode: number) {
  const handle = await open(file, CREATE, 0o600)
  let written = false

  try {
    await handle.chmod(mode & 0o777).catch(() => {})
    await handle.writeFile(data)
    await handle.sync()
    written = true

    return await handle.stat()
  } finally {
    await handle.close()
    if (!written) await rm(file, { force: true })
  }
}
