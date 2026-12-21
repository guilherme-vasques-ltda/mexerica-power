// Original clean-room implementation for Mexerica (MEP-1572).
// Every notification click gets the next number; work that waits (a listing, a retry) carries its
// own and stops as soon as it is no longer the latest.
let latest = 0

export function startClick(): number {
  latest += 1

  return latest
}

export const isLatestClick = (click: number): boolean => click === latest
