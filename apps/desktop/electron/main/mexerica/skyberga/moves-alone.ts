// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What changes in a window by itself, such as an advert that rotates: it is no proof that a click
// did something. Only texts that change in their place count as such, so whatever a click opens,
// closes or moves still proves it. Nothing here leaves this process.
import { still } from './step-evidence.ts'

import type { AxSnapshot } from './ax-resolver.ts'

type Seen = Pick<
  AxSnapshot,
  'nodes' | 'windowTitle' | 'windowFrame' | 'pid' | 'window_id' | 'surfaceIdentity' | 'site' | 'tab'
>

const pageOf = ({ pid, window_id, surfaceIdentity, windowTitle, site, tab }: Seen) =>
  JSON.stringify([pid, window_id, surfaceIdentity, windowTitle, site, tab])

/** Each control by where it starts, with what it says. */
function partsOf({ nodes, windowFrame }: Seen) {
  const parts = new Map<string, string>()

  for (const { role, depth, enabled, frame, label, title, description } of nodes) {
    const at = frame && [frame.x - windowFrame.x, frame.y - windowFrame.y].map(Math.round)
    const base = JSON.stringify([role, depth, enabled, at])
    let key = base

    while (parts.has(key)) key += '+'
    parts.set(key, JSON.stringify([label, title, description].map(still)))
  }

  return parts
}

/** The places whose text changed, or null when controls came, went, moved or switched on or off. */
function retold(before: Map<string, string>, after: Map<string, string>) {
  if (before.size !== after.size) return null
  const places: string[] = []

  for (const [key, text] of after) {
    const was = before.get(key)

    if (was === undefined) return null
    if (was !== text) places.push(key)
  }

  return places
}

/** Bench only: what differs between two readings of an invented page. */
export function benchDiff(before: Seen, after: Seen) {
  const a = partsOf(before)
  const b = partsOf(after)

  return {
    page: pageOf(before) === pageOf(after) ? 'same' : [pageOf(before), pageOf(after)],
    gone: [...a].filter(([key]) => !b.has(key)).slice(0, 4),
    came: [...b].filter(([key]) => !a.has(key)).slice(0, 4),
    told: [...b].filter(([key, text]) => a.has(key) && a.get(key) !== text).slice(0, 4),
  }
}

export function createMovesAlone() {
  let page = ''
  let last: Map<string, string> | null = null
  let alone = new Set<string>()

  const told = (before: Seen, after: Seen) =>
    pageOf(before) === pageOf(after) ? retold(partsOf(before), partsOf(after)) : null

  return {
    /** A reading with no action of ours since the one before it. */
    idle(seen: Seen) {
      const parts = partsOf(seen)

      if (page !== pageOf(seen)) alone = new Set()
      else if (last) for (const place of retold(last, parts) ?? []) alone.add(place)
      page = pageOf(seen)
      last = parts
    },
    /** An action went out: what changes from here on may be its doing. */
    acted() {
      last = null
    },
    /** Whether nothing but one text in its own place changed: an advert may have done it too. */
    oneText: (before: Seen, after: Seen) => told(before, after)?.length === 1,
    /** Whether all that changed since `before` changes by itself too. */
    only(before: Seen, after: Seen) {
      const places = pageOf(before) === page ? told(before, after) : null

      return !!places?.length && places.every((place) => alone.has(place))
    },
  }
}
