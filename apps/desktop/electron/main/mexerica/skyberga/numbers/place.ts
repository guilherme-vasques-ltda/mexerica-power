// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where each number sits by its control, in the points of the screen.
import type { Numbered } from './targets.ts'

export type Badge = {
  x: number
  y: number
  width: number
  height: number
  text: string
  chosen?: true
  around?: { x: number; y: number; width: number; height: number }
}
const HEIGHT = 20

const crowded = (one: Numbered, all: readonly Numbered[]) =>
  one.box.height <= 48 &&
  one.box.width <= 64 &&
  all.some(
    (other) =>
      other !== one &&
      other.box.width <= 64 &&
      Math.abs(other.box.y - one.box.y) < 8 &&
      Math.abs(other.box.x - one.box.x) <= one.box.width + 12,
  )

export function badges(
  page: readonly Numbered[],
  first: number,
  window: { x: number; y: number; width: number; height: number },
): Badge[] {
  return page.map((one, at) => {
    const text = String(first + at)
    const width = text.length === 1 ? 20 : 12 + text.length * 7.5
    const { x, y, width: w, height: h } = one.box
    let place = { x: x - width * 0.7, y: y - HEIGHT * 0.7 }

    if (one.role === 'AXLink') place = { x: x - width - 2, y: y + (h - HEIGHT) / 2 }
    // Packed together: under its own button, and mostly on it so that it is not read as the next's.
    else if (crowded(one, page)) place = { x: x + (w - width) / 2, y: y + h - HEIGHT * 0.7 }
    else if (w > 60 && h > 60) place = { x: x + 4, y: y + 4 }

    return {
      x: Math.round(Math.max(window.x - 10, Math.max(0, place.x))),
      y: Math.round(Math.max(window.y - 10, Math.max(0, place.y))),
      width: Math.round(width),
      height: HEIGHT,
      text,
    }
  })
}

/** The one chosen is drawn alone, a quarter larger, with its control outlined. */
export const chosenBadge = (
  { x, y, width, height, text }: Badge,
  around: NonNullable<Badge['around']>,
): Badge => ({
  x: Math.round(x - width / 8),
  y: Math.round(y - height / 8),
  width: Math.round(width * 1.25),
  height: height * 1.25,
  text,
  chosen: true,
  around,
})
