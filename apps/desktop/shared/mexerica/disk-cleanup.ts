// What the person approved removing on their own Mac and what came of it: areas and sizes, no path.
import type { DiskAreaId } from './disk-space.ts'

/**
 * `open`: a program is using it. `changed`: used again after the list was made. `unknown`: the app
 * could not make sure. All three stay as they were.
 */
export const CLEANUP_RESULTS = [
  'removed',
  'partly',
  'open',
  'changed',
  'unknown',
  'failed',
] as const
export type CleanupResult = (typeof CLEANUP_RESULTS)[number]

/** The most each area could give back by removing only what is idle in it. */
export type ReadySpace = Partial<Record<DiskAreaId, number>>

export type Cleanup = {
  items: { id: DiskAreaId; result: CleanupResult }[]
  freeBefore: number
  freeAfter: number
}
