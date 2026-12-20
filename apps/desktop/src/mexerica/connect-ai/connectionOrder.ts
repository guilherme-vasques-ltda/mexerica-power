// The order of Connect your AI is the team's fallback chain: each connection's fallback is the
// one below it, so a conversation moves down the list when one runs out, goes offline or fails.

export type Fallbacks = Readonly<Record<string, string | null | undefined>>

/** The rows in chain order: each chain from its first link, then the rows in none. */
export function chainOrder(ids: readonly string[], fallbacks: Fallbacks): string[] {
  const listed = new Set(ids)
  const pointed = new Set(
    ids
      .map((id) => fallbacks[id])
      .filter((next): next is string => Boolean(next && listed.has(next))),
  )
  const order: string[] = []
  const follow = (start: string) => {
    let id: string | null | undefined = start

    while (id && listed.has(id) && !order.includes(id)) {
      order.push(id)
      id = fallbacks[id]
    }
  }

  const heads = ids.filter((id) => !pointed.has(id))
  const linked = (id: string) => Boolean(fallbacks[id] && listed.has(fallbacks[id]))

  for (const id of heads) if (linked(id)) follow(id)
  for (const id of heads) follow(id)
  for (const id of ids) follow(id)

  return order
}

/** The fallbacks to save so the chain follows `order`; the last row stops pointing into it. */
export function chainWrites(order: readonly string[], fallbacks: Fallbacks) {
  const listed = new Set(order)
  const writes: [string, string | null][] = []

  order.forEach((id, index) => {
    const next = order[index + 1]

    if (next) {
      if (fallbacks[id] !== next) writes.push([id, next])
    } else if (fallbacks[id] && listed.has(fallbacks[id])) writes.push([id, null])
  })

  return writes
}

/** `order` with the row at `index` moved one step up (-1) or down (+1). */
export function moved(order: readonly string[], index: number, step: -1 | 1) {
  const to = index + step

  if (to < 0 || to >= order.length) return [...order]
  const next = [...order]

  ;[next[index], next[to]] = [next[to]!, next[index]!]

  return next
}

/** The rows in a chain: each points to a listed row or a listed row points to it. */
export function inChain(ids: readonly string[], fallbacks: Fallbacks): Set<string> {
  const listed = new Set(ids)
  const chained = new Set<string>()

  for (const id of ids) {
    const next = fallbacks[id]

    if (next && next !== id && listed.has(next)) chained.add(id).add(next)
  }

  return chained
}

/** The fallbacks to save so `id` leaves the chain: the row before it points past it. */
export function leaveWrites(id: string, ids: readonly string[], fallbacks: Fallbacks) {
  const listed = new Set(ids)
  const after = fallbacks[id]
  const next = after && listed.has(after) ? after : null
  const writes: [string, string | null][] = ids
    .filter((row) => row !== id && fallbacks[row] === id)
    .map((row) => [row, next && next !== row ? next : null])

  if (fallbacks[id]) writes.push([id, null])

  return writes
}
