// What in an area the person may approve removing, folder by folder, each with its own age and size.
// The paths never leave the main side of the app; the window gets only how much, by area.
import { AREA_PATHS } from './areas.ts'
import { IDLE_DAYS, idleDaysOf } from './units.ts'

import type { Stats } from 'node:fs'
import type { DiskAreaId } from '../../../../shared/mexerica/disk-space.ts'

const MIN_BYTES = 1024 * 1024

type Folder = { newest: number; bytes: number }
export type Ready = { folders: Map<string, Folder>; shared: boolean }
/** Paths below the home. */
export type ReadyArea = { paths: string[]; bytes: number }
export type ReadyAreas = Partial<Record<DiskAreaId, ReadyArea>>

export const emptyReady = (): Ready => ({ folders: new Map(), shared: false })

/**
 * When something last changed. Unpacked files keep the dates they were packed with, so the change
 * time says when they got here, or when a project last linked to them.
 */
export const changedAt = (stat: Stats) => Math.max(stat.mtimeMs, stat.ctimeMs)

export function noteReady(
  ready: Ready,
  id: DiskAreaId,
  below: string,
  stat: Stats,
  at: number,
  bytes: number,
) {
  const { paths, remove, shared } = AREA_PATHS[id]

  if (!remove) return
  if (shared?.test(below)) ready.shared = true
  const root = paths.find((each) => below === each || below.startsWith(`${each}/`))

  if (!root || (remove === 'each' && below === root)) return
  const key =
    remove === 'whole'
      ? root
      : `${root}/${below
          .slice(root.length + 1)
          .split('/', 1)
          .join('')}`
  const known = ready.folders.get(key)

  if (!known && !(key === below && stat.isDirectory())) return
  const folder = known ?? { newest: 0, bytes: 0 }

  folder.newest = Math.max(folder.newest, at)
  // A file with another name elsewhere may give nothing back, so it is not promised.
  if (stat.isDirectory() || stat.nlink < 2) folder.bytes += bytes
  ready.folders.set(key, folder)
}

export function readyArea({ folders, shared }: Ready, now: number): ReadyArea | undefined {
  if (shared) return
  const idle = [...folders].filter(
    ([, { newest, bytes }]) => idleDaysOf(newest, now) > IDLE_DAYS && bytes >= MIN_BYTES,
  )

  if (idle.length === 0) return

  return {
    paths: idle.map(([below]) => below),
    bytes: idle.reduce((sum, [, { bytes }]) => sum + bytes, 0),
  }
}
