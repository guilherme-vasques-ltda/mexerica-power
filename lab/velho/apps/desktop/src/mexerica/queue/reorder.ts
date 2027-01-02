/** The ids after moving `moved` to where `target` is; unchanged when either is missing. */
export function movedOrder(ids: string[], moved: string, target: string): string[] {
  const from = ids.indexOf(moved)
  const to = ids.indexOf(target)

  if (from < 0 || to < 0 || from === to) return ids
  const next = ids.filter((id) => id !== moved)

  next.splice(to, 0, moved)

  return next
}

/** The items in `order`; ones it does not list keep their place after the listed ones. */
export function inOrder<T extends { id: string }>(items: T[], order: string[] | null): T[] {
  if (!order) return items
  const rank = new Map(order.map((id, index) => [id, index]))

  return items
    .map((item, index) => ({ item, rank: rank.get(item.id) ?? order.length + index }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item)
}
