// Where the person was on each page, so coming back lands on the same row and scroll.
import { useEffect, useRef } from 'react'

export type Spot = {
  scroll: number
  row?: string
  /** The identifier of the issue that was left, for the way back. */
  from?: string
}

function restore(box: HTMLElement, spot: Spot) {
  const row = spot.row ? box.querySelector<HTMLElement>(`[data-open="${spot.row}"]`) : null

  // The sub-issues arrive after the issue: wait for the row the person left from.
  if (spot.row && !row) return false
  box.scrollTop = spot.scroll
  row?.focus({ preventScroll: true })

  return true
}

export function usePlace(spots: Map<string, Spot>, issueId: string, ready: boolean) {
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const box = scroller.current
    const spot = spots.get(issueId)

    if (ready && box && spot && restore(box, spot)) spots.delete(issueId)
  })

  return scroller
}
