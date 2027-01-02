// A scan of a folder that never follows a link (MEP-1305): `lstat` only, bounded in entries and
// depth, and blind to the folders tools rebuild and to the copies themselves.
import { lstatSync } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'

import { controls, isInside } from '../../project-workspaces/paths.ts'

import { LIMITS, RESTORE_PREFIX, SKIPPED_NAMES } from './limits.ts'

import type { Entry, EntryKind, Scan } from './types.ts'
import type { Dirent } from 'node:fs'

type Stats = Awaited<ReturnType<typeof lstat>>

function kindOf(stat: Stats): EntryKind {
  if (stat.isSymbolicLink()) return 'link'
  if (stat.isFile()) return 'file'

  return stat.isDirectory() ? 'dir' : 'other'
}

/** Names in the same order everywhere, whatever the language: by code point, not by locale. */
export const byCodePoint = (a: string, b: string) => Number(a > b) - Number(a < b)

export function entryOf(stat: Stats): Entry {
  return {
    kind: kindOf(stat),
    size: Number(stat.size),
    mtimeMs: Number(stat.mtimeMs),
    ctimeMs: Number(stat.ctimeMs),
    dev: Number(stat.dev),
    ino: Number(stat.ino),
    mode: Number(stat.mode) & 0o7777,
    nlink: Number(stat.nlink),
  }
}

const skipped = (name: string) =>
  SKIPPED_NAMES.has(name) || name.startsWith(RESTORE_PREFIX) || controls.test(name)

const SLOW_CALL_MS = 0.2
const SLOW_CALLS = 8
const STRETCH = 500

/**
 * `lstat`, in place for a plain file: on a local disk a trip to the thread pool costs far more
 * than the call. A folder may be another disk that hangs, so it always takes the trip, and so
 * does every file once most calls wait on the disk: the worker never stands still for one folder.
 */
function statReader() {
  let slow = 0
  let calls = 0

  return async (file: string, plain: boolean) => {
    if (!plain || slow >= SLOW_CALLS) return lstat(file)
    calls += 1
    if (calls % STRETCH === 0) await setImmediate()
    const from = performance.now()
    const stat = lstatSync(file)

    slow = Math.max(slow + (performance.now() - from > SLOW_CALL_MS ? 1 : -1), 0)

    return stat
  }
}

const list = (dir: string) => readdir(dir, { withFileTypes: true })

/** `avoid` is every folder the scan must not enter, the copies included. */
export async function walk(
  root: string,
  avoid: string[] = [],
  limits: Pick<typeof LIMITS, 'entries' | 'depth'> = LIMITS,
): Promise<Scan> {
  const entries: Record<string, Entry> = {}
  let count = 0
  let partial = false
  const read = statReader()
  const near = avoid.filter((folder) => isInside(root, folder) || isInside(folder, root))
  const visit = async (dir: string, rel: string, depth: number): Promise<void> => {
    let names: Dirent[]

    try {
      // Where a disk does not tell the types, one entry gone meanwhile fails the list: ask again.
      names = await list(dir).catch(() => list(dir))
      names.sort((a, b) => byCodePoint(a.name, b.name))
    } catch {
      partial = true

      return
    }
    for (const item of names) {
      const { name } = item

      if (skipped(name) || name.includes('/') || name.includes('\\')) continue
      if (count >= limits.entries) {
        partial = true

        return
      }
      const abs = path.join(dir, name)

      if (near.some((folder) => isInside(folder, abs))) continue
      const childRel = rel ? `${rel}/${name}` : name
      let stat: Stats

      try {
        stat = await read(abs, item.isFile())
      } catch {
        partial = true
        continue
      }
      count += 1
      const entry = entryOf(stat)

      entries[childRel] = entry
      if (entry.kind !== 'dir') continue
      if (depth + 1 >= limits.depth) partial = true
      else await visit(abs, childRel, depth + 1)
    }
  }

  await visit(root, '', 0)

  return { entries, partial }
}
