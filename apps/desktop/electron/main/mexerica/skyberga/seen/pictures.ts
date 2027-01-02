// The picture of a window that the AI of the conversation may point at. Each one is good for a single
// click, for a short time, and only in the request it was taken for. It is kept in memory alone.
import { randomUUID } from 'node:crypto'

import { sameGrant } from '../safety-gate.ts'

import type { Bounds, SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'

const LIVES_MS = 30_000
/** How finely a place in the picture is told, on each side. */
const GRID = 1000

export type SeenPicture = {
  grant: SkybergaGrant
  turnId: string
  /** What the window was, as the reading taken with the picture tells it. */
  content: string
  tab?: string
  area: Bounds
  /** As the screen was, to compare right before the click. */
  bytes: Uint8Array
}
export type SeenAt = { x: number; y: number }

const inGrid = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= GRID

export function createSeenPictures(now: () => number = () => performance.now()) {
  const gone = new Set<() => void>()

  let held: (SeenPicture & { id: string; until: number }) | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function drop() {
    clearTimeout(timer)
    held?.bytes.fill(0)
    held = null
    for (const tell of gone) tell()
  }

  return {
    /** Takes the place of the one before. */
    keep(picture: SeenPicture) {
      drop()
      const id = randomUUID()

      held = { ...picture, id, until: now() + LIVES_MS }
      timer = setTimeout(drop, LIVES_MS)
      timer.unref()

      return id
    },
    /** Spent here, before anything is tried: a click that fails needs another picture. */
    spend(id: unknown, at: { x: unknown; y: unknown }, grant: SkybergaGrant, turnId: string) {
      const picture = held

      if (!picture || picture.id !== id) return null
      clearTimeout(timer)
      held = null
      if (
        now() >= picture.until ||
        picture.turnId !== turnId ||
        !sameGrant(picture.grant, grant) ||
        !inGrid(at.x) ||
        !inGrid(at.y)
      ) {
        picture.bytes.fill(0)

        return null
      }
      const { area } = picture
      // The far edge belongs to what is beside the picture.
      const along = (from: number, size: number, part: number) =>
        Math.min(from + (size * part) / GRID, from + size - 1)

      return {
        picture,
        point: { x: along(area.x, area.width, at.x), y: along(area.y, area.height, at.y) },
      }
    },
    holds: (id: string) => held?.id === id,
    /** Whoever keeps a copy lets go of it too. */
    onDrop(tell: () => void) {
      gone.add(tell)
    },
    /** A pause, another tab, any other step or the end of the session. */
    drop,
  }
}
