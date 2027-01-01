// The place an issue takes among its sisters when moved: a number between its neighbours.
import type { Issue } from '../../../../shared/mexerica/project-issues/model'

export function reordered(list: Issue[], id: string, to: number) {
  const moved = list.find((each) => each.id === id)
  const rest = list.filter((each) => each.id !== id)

  if (!moved || to < 0 || to > rest.length || list[to]?.id === id) return null
  const before = rest[to - 1]?.subIssueSortOrder
  const after = rest[to]?.subIssueSortOrder
  const order =
    before != null && after != null
      ? (before + after) / 2
      : before != null
        ? before + 1
        : after != null
          ? after - 1
          : to

  rest.splice(to, 0, { ...moved, subIssueSortOrder: order })

  return { list: rest, order, moved }
}
