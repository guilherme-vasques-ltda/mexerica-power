import type { MouseEvent } from 'react'

type Tick = { id: string; at: number; y: number }

/** The usual longest double click; and how far a second press may land from the first, in px. */
const DOUBLE_CLICK_MS = 500
const SAME_SPOT = 20

/**
 * A ticked task leaves the list and the next one takes its place, under the pointer. This tells
 * whether a click is the rest of the double click that ticked `last`, so it does not tick the task
 * that slid in. `detail` counts the clicks made in one spot; it is 0 for a key or an assistive tool.
 */
export function restOfDoubleClick(
  last: Tick | undefined,
  id: string,
  { detail, timeStamp, clientY }: Pick<MouseEvent, 'detail' | 'timeStamp' | 'clientY'>,
): boolean {
  return (
    last !== undefined &&
    last.id !== id &&
    detail > 1 &&
    timeStamp - last.at < DOUBLE_CLICK_MS &&
    Math.abs(clientY - last.y) < SAME_SPOT
  )
}
