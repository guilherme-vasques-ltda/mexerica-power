// The only code that removes what the Maintenance Bot found. It takes folders below the home that
// the app itself chose; nothing from a server, a Bot or the window reaches it as a path.
import { randomUUID } from 'node:crypto'
import { chmod, lstat, open, readdir, realpath, rename, rm } from 'node:fs/promises'
import path from 'node:path'

import { asideName, asideOf } from '../disk-space/areas.ts'

import type { FileHandle } from 'node:fs/promises'
import type { CleanupResult } from '../../../../shared/mexerica/disk-cleanup.ts'

/** Every path each program has open now; it throws when that is not known. */
export type OpenPaths = () => Promise<{ pid: number; path: string }[]>

type Outcome = 'removed' | 'open' | 'unknown' | 'failed'
/** Disks may keep a name in another Unicode form or letter case than the one it was asked by. */
const plain = (target: string) => target.normalize('NFC').toLowerCase()

/** A folder of the person's, on the home's disk, reached without any link. */
async function plainFolder(home: string, target: string) {
  const [stat, base, real, realHome] = await Promise.all([
    lstat(target),
    lstat(home),
    realpath(target),
    realpath(home),
  ])
  const ours = stat.isDirectory() && stat.dev === base.dev && stat.uid === base.uid

  if (!ours || plain(real) !== plain(path.join(realHome, path.relative(home, target))))
    throw new Error('Not a plain folder')

  return { real, stat }
}

/** Every folder inside, itself included; it throws when another disk is mounted in there. */
async function foldersIn(folder: string, device: number): Promise<{ at: string; mode: number }[]> {
  const { dev, mode } = await lstat(folder)

  if (dev !== device) throw new Error('Another disk')
  const inside: { at: string; mode: number }[] = [{ at: folder, mode }]

  for (const each of await readdir(folder, { withFileTypes: true }))
    if (each.isDirectory())
      for (const found of await foldersIn(path.join(folder, each.name), device)) inside.push(found)

  return inside
}

/**
 * Whether another program is in the folder. The app holds the folder open itself: unless the list
 * shows that, under one of these names, the list cannot be trusted about the rest of it.
 */
async function inUse(openPaths: OpenPaths, names: string[]): Promise<boolean> {
  const known = names.map(plain)
  const inside = (await openPaths())
    .map((each) => ({ pid: each.pid, at: plain(each.path) }))
    .filter(({ at }) => known.some((name) => at === name || at.startsWith(`${name}${path.sep}`)))
  const own = inside.filter(({ pid, at }) => pid === process.pid && known.includes(at))

  if (own.length === 0) throw new Error('Cannot tell what is open')

  return inside.length > own.length
}

const missing = (target: string) =>
  lstat(target).then(
    () => false,
    () => true,
  )

/**
 * The folder is first set aside under another name, so a tool that starts now makes a new one
 * instead of finding half of it. When a program is in it after all, it goes back to its place.
 */
async function removeFolder(home: string, from: string, openPaths: OpenPaths): Promise<Outcome> {
  let held: FileHandle | undefined
  let aside: string | undefined

  try {
    const { real, stat } = await plainFolder(home, from)

    await foldersIn(from, stat.dev)
    held = await open(from, 'r')
    if (await inUse(openPaths, [real])) return 'open'
    const name = path.basename(from)
    const to = path.join(path.dirname(from), asideName(asideOf(name) ?? name, randomUUID()))

    await rename(from, to)
    aside = to
    const moved = await lstat(to)

    if (moved.ino !== stat.ino || moved.dev !== stat.dev) throw new Error('Another folder')
    if (await inUse(openPaths, [real, path.join(path.dirname(real), path.basename(to))]))
      return 'open'
    const folders = await foldersIn(to, stat.dev)

    aside = undefined
    await held.close()
    held = undefined

    return await rmAll(to, folders)
  } catch {
    return 'unknown'
  } finally {
    await held?.close().catch(() => undefined)
    if (aside && (await missing(from))) await rename(aside, from).catch(() => undefined)
  }
}

/** Go keeps its modules read-only, which would stop the removal halfway. */
async function rmAll(target: string, folders: { at: string; mode: number }[]): Promise<Outcome> {
  try {
    for (const { at, mode } of folders)
      if ((mode & 0o700) !== 0o700) await chmod(at, (mode & 0o777) | 0o700)
    await rm(target, { recursive: true })

    return 'removed'
  } catch {
    return 'failed'
  }
}

export async function removeFolders(
  home: string,
  below: string[],
  openPaths: OpenPaths,
): Promise<CleanupResult> {
  const came: Outcome[] = []

  for (const each of below) came.push(await removeFolder(home, path.join(home, each), openPaths))
  if (came.every((one) => one === 'removed')) return 'removed'
  if (came.includes('failed')) return 'failed'
  if (came.includes('removed')) return 'partly'

  return came.includes('open') ? 'open' : 'unknown'
}
