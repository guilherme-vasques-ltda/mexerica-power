import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { promisify } from 'node:util'

import { analyzeDisk } from '../disk-space/index.ts'
import { startScan } from '../disk-space/scan.ts'

import { removeFolders } from './remove.ts'

import type {
  Cleanup,
  CleanupResult,
  ReadySpace,
} from '../../../../shared/mexerica/disk-cleanup.ts'
import type { DiskAreaId } from '../../../../shared/mexerica/disk-space.ts'
import type { ReadyAreas } from '../disk-space/ready.ts'
import type { OpenPaths } from './remove.ts'

const run = promisify(execFile)

/** What `lsof` lists, by program. */
export const openPathsFrom =
  (lsof: string): OpenPaths =>
  async () => {
    // Without a language, lsof writes accents as codes; an app opened from Finder has none.
    const { stdout } = await run(lsof, ['-nPw', '-Fpn'], {
      env: { LC_ALL: 'en_US.UTF-8' },
      timeout: 120_000,
      maxBuffer: 256 * 1024 * 1024,
    })
    let pid = 0

    return stdout.split('\n').flatMap((line) => {
      if (line.startsWith('p')) pid = Number(line.slice(1))

      return line.startsWith('n/') ? [{ pid, path: line.slice(1) }] : []
    })
  }

type CleanerDeps = {
  home: string
  /** What the analysis the person saw had as idle. */
  listed: (scan: number) => Promise<ReadyAreas>
  /** The same area, measured again now. */
  again: (id: DiskAreaId) => Promise<ReadyAreas>
  openPaths: OpenPaths
  free: () => Promise<number>
}

const deps: CleanerDeps = {
  home: homedir(),
  listed: (scan) => analyzeDisk.ready(scan),
  again: async (id) => {
    const scan = await startScan(homedir(), { only: [id] })

    await scan.finished

    return scan.ready()
  },
  openPaths: openPathsFrom('/usr/sbin/lsof'),
  free: async () => {
    const disk = await statfs(homedir())

    return disk.bavail * disk.bsize
  },
}

/** Removes only what the person was shown and approved, and only if it is still idle now. */
export function diskCleaner({ home, listed, again, openPaths: open, free }: CleanerDeps = deps) {
  let running = false

  const area = async (id: DiskAreaId, shown: string[]): Promise<CleanupResult> => {
    const now = new Set((await again(id))[id]?.paths)
    const same = shown.filter((each) => now.has(each))

    if (same.length === 0) return 'changed'
    const result = await removeFolders(home, same, open)

    return result === 'removed' && same.length < shown.length ? 'partly' : result
  }

  return {
    ready: async (scan: number): Promise<ReadySpace> =>
      Object.fromEntries(Object.entries(await listed(scan)).map(([id, { bytes }]) => [id, bytes])),
    /** Null when another one is going or none of these is in that analysis. */
    clean: async (scan: number, ids: DiskAreaId[]): Promise<Cleanup | null> => {
      if (running) return null
      running = true
      try {
        const known = await listed(scan)
        const approved = [...new Set(ids)].flatMap((id) => {
          const shown = known[id]?.paths

          return shown ? [{ id, shown }] : []
        })

        if (approved.length === 0) return null
        const freeBefore = await free()
        const items: Cleanup['items'] = []

        for (const { id, shown } of approved)
          items.push({ id, result: await area(id, shown).catch(() => 'unknown' as const) })

        return { items, freeBefore, freeAfter: await free() }
      } finally {
        running = false
      }
    },
  }
}

export const cleanDisk = diskCleaner()
