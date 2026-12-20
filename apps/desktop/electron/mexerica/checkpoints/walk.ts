// A scan of a folder that never follows a link (MEP-1305): `lstat` only, bounded in entries and
// depth, and blind to the folders tools rebuild and to the copies themselves.
import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'

import { controls, isInside } from '../../project-workspaces/paths.ts'

import { LIMITS, RESTORE_PREFIX, SKIPPED_NAMES } from './limits.ts'

import type { Entry, EntryKind, Scan } from './types.ts'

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

/** `avoid` is every folder the scan must not enter, the copies included. */
export async function walk(
  root: string,
  avoid: string[] = [],
  limits: Pick<typeof LIMITS, 'entries' | 'depth'> = LIMITS,
): Promise<Scan> {
  const entries: Record<string, Entry> = {}
  let count = 0
  let partial = false
  const visit = async (dir: string, rel: string, depth: number): Promise<void> => {
    let names: string[]

    try {
      names = (await readdir(dir)).sort(byCodePoint)
    } catch {
      partial = true

      return
    }
    for (const name of names) {
      if (skipped(name) || name.includes('/') || name.includes('\\')) continue
      if (count >= limits.entries) {
        partial = true

        return
      }
      const abs = path.join(dir, name)

      if (avoid.some((folder) => abs === folder || isInside(folder, abs))) continue
      const childRel = rel ? `${rel}/${name}` : name
      let stat: Stats

      try {
        stat = await lstat(abs)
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
