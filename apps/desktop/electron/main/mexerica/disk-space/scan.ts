// The Maintenance Bot's analysis: it lists folders and reads sizes and dates, and nothing else. The
// three calls below are all this folder may use of the file system (read-only.test.ts checks it), so
// no path through it can change or remove a file. Symbolic links and other disks are not followed.
import { lstat, readdir, statfs } from 'node:fs/promises'
import path from 'node:path'

import { DISK_AREAS } from '../../../../shared/mexerica/disk-space.ts'

import { AREA_PATHS } from './areas.ts'

import type { Stats } from 'node:fs'
import type { DiskAreaId, DiskItem, DiskReport } from '../../../../shared/mexerica/disk-space.ts'

const DAY_MS = 86_400_000

/** Something that can be made again counts as idle only after this many days without a change. */
export const IDLE_DAYS = 5
/** Smaller areas are left out: they do not help a full disk. */
export const MIN_BYTES = 50 * 1024 * 1024
/** Under the server's wait for this Mac's answer. */
export const SCAN_MS = 45_000
/** Node reads files on four threads; one stays free for the rest of the app. */
const READS_AT_ONCE = 3
const BLOCK = 512

export type ScanOptions = { now?: () => number; budgetMs?: number; minBytes?: number }

type Measure = {
  bytes: number
  newest: number
  partial: boolean
  denied: boolean
  found: boolean
  linked: Map<string, { seen: number; links: number; bytes: number }>
}

function limiter(max: number) {
  let running = 0
  const waiting: (() => void)[] = []

  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    else running += 1
    try {
      return await work()
    } finally {
      const next = waiting.shift()

      if (next) next()
      else running -= 1
    }
  }
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code

function count(into: Measure, stat: Stats) {
  const bytes = stat.blocks * BLOCK

  into.newest = Math.max(into.newest, stat.mtimeMs)
  if (stat.isDirectory() || stat.nlink < 2) {
    into.bytes += bytes

    return
  }
  // A file with another name elsewhere gives nothing back until its last name goes.
  const key = String(stat.ino)
  const link = into.linked.get(key) ?? { seen: 0, links: stat.nlink, bytes }

  link.seen += 1
  into.linked.set(key, link)
}

async function measure(
  roots: string[],
  except: ReadonlySet<string>,
  device: number,
  late: () => boolean,
  read: ReturnType<typeof limiter>,
): Promise<Measure> {
  const total: Measure = {
    bytes: 0,
    newest: 0,
    partial: false,
    denied: false,
    found: false,
    linked: new Map(),
  }
  const visit = async (target: string, root: boolean): Promise<string | undefined> => {
    if (late()) {
      total.partial = true

      return
    }
    try {
      const stat = await read(() => lstat(target))

      if (stat.dev !== device) return
      if (root && !stat.isDirectory()) return
      if (root) total.found = true
      count(total, stat)

      return stat.isDirectory() ? target : undefined
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') total.partial = true
    }
  }
  let folders = (await Promise.all(roots.map((root) => visit(root, true)))).filter(
    (folder) => folder !== undefined,
  )
  const top = new Set(folders)

  while (folders.length > 0) {
    const folder = folders.pop()!

    if (late()) {
      total.partial = true
      break
    }
    let names: string[] = []

    try {
      names = await read(() => readdir(folder))
    } catch (error) {
      if (codeOf(error) === 'ENOENT') continue
      total.partial = true
      if (top.has(folder)) total.denied = true
    }
    if (top.has(folder)) names = names.filter((name) => !except.has(name))
    const inside = await Promise.all(names.map((name) => visit(path.join(folder, name), false)))

    folders = folders.concat(inside.filter((next) => next !== undefined))
  }
  for (const link of total.linked.values()) if (link.seen >= link.links) total.bytes += link.bytes

  return total
}

const AGAIN = new Set(['build', 'packages'])

function verdictOf(id: DiskAreaId, idleDays: number): DiskItem['verdict'] {
  if (!AGAIN.has(DISK_AREAS[id])) return 'ask'

  return idleDays > IDLE_DAYS ? 'again' : 'recent'
}

/** Measures the known areas below `home`, largest first. */
export async function scanDisk(home: string, options: ScanOptions = {}): Promise<DiskReport> {
  const now = options.now ?? Date.now
  const minBytes = options.minBytes ?? MIN_BYTES
  const started = now()
  const budget = options.budgetMs ?? SCAN_MS
  const late = () => now() - started >= budget
  const read = limiter(READS_AT_ONCE)
  const device = (await lstat(home)).dev
  const items: DiskItem[] = []
  const unread: DiskAreaId[] = []

  await Promise.all(
    (Object.keys(AREA_PATHS) as DiskAreaId[]).map(async (id) => {
      const { paths, except = [] } = AREA_PATHS[id]
      const roots = paths.map((each) => path.join(home, each))
      const found = await measure(roots, new Set(except), device, late, read)

      if (found.denied) unread.push(id)
      if (!found.found || found.bytes < minBytes) return
      const idleDays = Math.max(0, Math.floor((started - found.newest) / DAY_MS))

      items.push({
        id,
        // An area not read to the end may hold something newer.
        verdict: verdictOf(id, found.partial ? 0 : idleDays),
        bytes: found.bytes,
        idleDays,
        partial: found.partial,
      })
    }),
  )
  const disk = await statfs(home)

  items.sort((left, right) => right.bytes - left.bytes)
  unread.sort((left, right) => left.localeCompare(right))

  return {
    freeBytes: disk.bavail * disk.bsize,
    totalBytes: disk.blocks * disk.bsize,
    items,
    unread,
  }
}
