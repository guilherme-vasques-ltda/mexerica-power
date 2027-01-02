// The press on a place told by its picture, as the executor takes it.
import { isBounds } from '../../../../../../../packages/skyberga/src/v1.2.ts'

import type { Bounds } from '../../../../../../../packages/skyberga/src/v1.2.ts'

export type SeenInput = {
  action: 'click_seen'
  role: string
  bounds: Bounds
  /** What was around the place, compared right before the press. */
  seen: { area: Bounds; png: string }
}

export const isSeenInput = ({ role, bounds, seen }: SeenInput) =>
  /^AX[A-Za-z]{1,40}$/u.test(role) &&
  isBounds(bounds) &&
  isBounds(seen.area) &&
  seen.png.length <= 3_000_000 &&
  /^[A-Za-z0-9+/]+={0,2}$/u.test(seen.png)
