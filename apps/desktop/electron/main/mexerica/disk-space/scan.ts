// The Maintenance Bot's analysis: it lists folders, reads sizes and dates and asks Git what was not
// sent (unsent.ts). The three calls below are all this folder may use of the file system
// (read-only.test.ts checks it), so no path through it can change or remove a file. Symbolic links and other disks are not followed.
import { lstat, readdir, statfs } from 'node:fs/promises'
import path from 'node:path'

import { DISK_AREAS } from '../../../../shared/mexerica/disk-space.ts'

import { AREA_PATHS, asideOf } from './areas.ts'
import { limiter } from './limiter.ts'
import { changedAt, emptyReady, noteReady, readyArea } from './ready.ts'
import { IDLE_DAYS, askGit, idleDaysOf, isBare, partsOf, unitOf } from './units.ts'

import type { Stats } from 'node:fs'
import type {
  DiskAreaId,
  DiskItem,
  DiskReport,
  UnsentFolders,
} from '../../../../shared/mexerica/disk-space.ts'
import type { Ready, ReadyAreas } from './ready.ts'
import type { Unit } from './units.ts'

/** Smaller areas are left out: they do not help a full disk. */
export const MIN_BYTES = 50 * 1024 * 1024
/** Node reads files on four threads; one stays free for the rest of the app. */
const READS_AT_ONCE = 3
const BLOCK = 512
const AGAIN = new Set(['build', 'packages'])
/** What the person's work takes shows even when small: what matters there is how much of it is idle. */
const MIN_WORK_BYTES = 1024 * 1024
/** Git processes at once, for all areas together. */
const GIT_AT_ONCE = 2

export type ScanOptions = {
  now?: () => number
  minBytes?: number
  /** Asked before each read; once true, the analysis stops where it is. */
  stop?: () => boolean
  /** Measures only these areas. */
  only?: DiskAreaId[]
  changed?: (stat: Stats) => number
}

export type Scan = {
  id: number
  /** What is known so far; the same as the final answer once `finished` resolves. */
  report: () => Promise<DiskReport>
  finished: Promise<void>
  /** Where the work not sent is, below the home. For this computer's own window, never the server. */
  unsentFolders: () => UnsentFolders
  /** What the person may approve removing. It has the paths, so it stays on the main side of the app. */
  ready: () => ReadyAreas
}

type Measure = {
  bytes: number
  newest: number
  partial: boolean
  denied: boolean
  found: boolean
  done: boolean
  linked: Map<string, { seen: number; links: number; bytes: number }>
  units: Unit[]
  ready: Ready
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code

function count(into: Measure, stat: Stats, at: number) {
  const bytes = stat.blocks * BLOCK

  into.newest = Math.max(into.newest, at)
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

const emptyMeasure = (): Measure => ({
  bytes: 0,
  newest: 0,
  partial: false,
  denied: false,
  found: false,
  done: false,
  linked: new Map(),
  units: [],
  ready: emptyReady(),
})

const OWNED = new Set(Object.values(AREA_PATHS).flatMap(({ paths }) => paths))

type Reading = {
  home: string
  device: number
  late: () => boolean
  changed: (stat: Stats) => number
  read: ReturnType<typeof limiter>
  git: ReturnType<typeof limiter>
}

type Found = { folder: string; root: string; unit?: Unit }

/** The area's places and, beside them, what a removal cut short had set aside. */
async function rootsOf(id: DiskAreaId, home: string, read: Reading['read']) {
  const { paths, remove } = AREA_PATHS[id]
  const places = await Promise.all(
    paths.map(async (below) => {
      const place = path.join(home, below)
      const parent = path.dirname(place)
      const names = remove === 'whole' ? await read(() => readdir(parent)).catch(() => []) : []
      const left = names.filter((name) => asideOf(name) === path.basename(place))

      return [place, ...left.map((name) => path.join(parent, name))]
    }),
  )

  return places.flat()
}

async function measure(total: Measure, id: DiskAreaId, reading: Reading): Promise<void> {
  const { home, device, late, read } = reading
  const each = AREA_PATHS[id].remove === 'each'
  const visit = async (target: string, from?: Found): Promise<Found | undefined> => {
    const below = path.relative(home, target)

    if (from && (OWNED.has(below) || (!each && asideOf(path.basename(target))))) return
    if (late()) {
      total.partial = true

      return
    }
    try {
      const stat = await read(() => lstat(target))

      if (stat.dev !== device) {
        total.ready.keep = true

        return
      }
      if (!from && !stat.isDirectory() && !stat.isFile()) return
      if (!from) total.found = true
      // What can be made again is as new as its last use; the person's own things, as their content.
      const at = AGAIN.has(DISK_AREAS[id]) ? reading.changed(stat) : stat.mtimeMs

      count(total, stat, at)
      const root = from?.root ?? below

      noteReady(total.ready, id, { below, root, stat, at, bytes: stat.blocks * BLOCK })
      const unit = unitOf(total.units, id, below, stat, from?.unit)

      if (unit) unit.newest = Math.max(unit.newest, stat.mtimeMs)
      if (from && unit && path.basename(target) === '.git')
        unit.repositories.push({ root: from.folder, linked: !stat.isDirectory() })

      return stat.isDirectory() ? { folder: target, root, unit } : undefined
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') total.partial = true
    }
  }
  const roots = await rootsOf(id, home, read)
  let folders = (await Promise.all(roots.map((root) => visit(root)))).filter(
    (found) => found !== undefined,
  )
  const top = new Set(folders)

  while (folders.length > 0) {
    const from = folders.pop()!

    if (late()) {
      total.partial = true
      break
    }
    let names: string[] = []

    try {
      names = await read(() => readdir(from.folder))
    } catch (error) {
      if (codeOf(error) === 'ENOENT') continue
      total.partial = true
      if (from.unit) from.unit.unsure = true
      if (top.has(from)) total.denied = true
    }
    if (from.unit && isBare(from.folder, names)) from.unit.unsure = true
    const inside = await Promise.all(names.map((name) => visit(path.join(from.folder, name), from)))

    folders = folders.concat(inside.filter((next) => next !== undefined))
  }
  if (AREA_PATHS[id].folders)
    await Promise.all(total.units.map((unit) => reading.git(() => askGit(unit, late))))
  total.done = !late()
}

function bytesOf(found: Measure) {
  let bytes = found.bytes

  for (const link of found.linked.values()) if (link.seen >= link.links) bytes += link.bytes

  return bytes
}

function verdictOf(id: DiskAreaId, idleDays: number): DiskItem['verdict'] {
  if (!AGAIN.has(DISK_AREAS[id])) return 'ask'

  return idleDays > IDLE_DAYS ? 'again' : 'recent'
}

/** Starts measuring the known areas below the home. It has no time limit: it can be asked as it goes. */
export async function startScan(home: string, options: ScanOptions = {}): Promise<Scan> {
  const started = (options.now ?? Date.now)()
  const minBytes = options.minBytes ?? MIN_BYTES
  const stop = options.stop ?? (() => false)
  const reading: Reading = {
    home,
    device: (await lstat(home)).dev,
    late: stop,
    changed: options.changed ?? changedAt,
    read: limiter(READS_AT_ONCE),
    git: limiter(GIT_AT_ONCE),
  }
  const areas = (options.only ?? (Object.keys(AREA_PATHS) as DiskAreaId[])).map((id) => ({
    id,
    found: emptyMeasure(),
  }))
  const itemOf = ({ id, found }: (typeof areas)[number]): DiskItem[] => {
    const bytes = bytesOf(found)
    const least = DISK_AREAS[id] === 'work' ? Math.min(minBytes, MIN_WORK_BYTES) : minBytes

    if (!found.found || bytes < least) return []
    const idleDays = idleDaysOf(found.newest, started)
    const partial = found.partial || !found.done

    // An area not read to the end may hold something newer.
    return [
      {
        id,
        verdict: verdictOf(id, partial ? 0 : idleDays),
        bytes,
        idleDays,
        partial,
        ...(found.done && found.units.length > 0
          ? { parts: partsOf(id, found.units, started) }
          : {}),
      },
    ]
  }

  return {
    id: started,
    finished: Promise.all(areas.map(({ id, found }) => measure(found, id, reading))).then(
      () => undefined,
    ),
    unsentFolders: () =>
      Object.fromEntries(
        areas.flatMap(({ id, found }) => {
          const folders = found.units.flatMap(({ unsentIn }) =>
            unsentIn ? [path.relative(home, unsentIn)] : [],
          )

          return folders.length > 0
            ? [[id, folders.sort((left, right) => left.localeCompare(right))]]
            : []
        }),
      ),
    ready: () =>
      Object.fromEntries(
        areas.flatMap(({ id, found }) => {
          const area = found.done && !found.partial ? readyArea(found.ready, started) : undefined

          return area ? [[id, area]] : []
        }),
      ),
    report: async () => {
      const disk = await statfs(home)
      const items = areas.flatMap(itemOf)
      const unread = areas.filter(({ found }) => found.denied).map(({ id }) => id)

      items.sort((left, right) => right.bytes - left.bytes)

      return {
        scan: started,
        measured: areas.filter(({ found }) => found.done).length,
        places: areas.length,
        freeBytes: disk.bavail * disk.bsize,
        totalBytes: disk.blocks * disk.bsize,
        items,
        unread,
      }
    },
  }
}
