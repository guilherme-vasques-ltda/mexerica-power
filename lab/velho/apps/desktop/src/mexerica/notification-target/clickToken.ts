// Original clean-room implementation for Mexerica (MEP-1572).
// Every notification click gets the next number; work that waits (a listing, a retry) carries its
// own and stops as soon as it is no longer the latest. The main process counts the clicks as they
// are made (clickSeq), so one that arrives late, by any path, is told apart from the newest.
let latest = 0
let lastSeq = 0

/** The token of a click that is the newest so far, or null for one an newer click has overtaken. */
export function startClick(clickSeq: number): number | null {
  if (clickSeq <= lastSeq) return null
  lastSeq = clickSeq
  latest += 1

  return latest
}

export const isLatestClick = (click: number): boolean => click === latest
