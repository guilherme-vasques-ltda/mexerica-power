// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { BarSpot } from './bar-place.ts'

const MAX_SCREENS = 32
const fraction = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1

/** Where the person left the bar on each monitor. A file that cannot be read is no place. */
export function createBarSpots(dir: string) {
  const file = join(dir, 'skyberga-bar.json')
  const spots = new Map<string, BarSpot>()

  try {
    const stored: unknown = JSON.parse(readFileSync(file, 'utf8'))

    for (const [key, value] of Object.entries(stored ?? {})) {
      const { x, y } = (value ?? {}) as Partial<Record<string, unknown>>

      if (fraction(x) && fraction(y)) spots.set(key, { x, y })
    }
  } catch {
    // The first run has no file.
  }

  return {
    get: (key: string) => spots.get(key) ?? null,
    set(key: string, spot: BarSpot | null) {
      if (!spot && !spots.has(key)) return
      spots.delete(key)
      if (spot)
        spots.set(key, {
          x: Math.min(1, Math.max(0, spot.x)),
          y: Math.min(1, Math.max(0, spot.y)),
        })
      try {
        writeFileSync(
          file + '.tmp',
          JSON.stringify(Object.fromEntries([...spots].slice(-MAX_SCREENS))),
        )
        renameSync(file + '.tmp', file)
      } catch {
        // The place still holds until the app closes.
      }
    },
  }
}
