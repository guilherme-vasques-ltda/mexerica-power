// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AxSnapshot } from './ax-resolver.ts'

/** A page that grows past its window gets a scroll bar, which says nothing when it has no text. */
export function withoutScrollBars(nodes: AxSnapshot['nodes']) {
  const bars = new Set<number>()

  return nodes.filter(({ index, role, parent_index, label, title, description }) => {
    const bare = !label && !title && !description

    if (!bare || (role !== 'AXScrollBar' && !bars.has(parent_index ?? -1))) return true
    bars.add(index)

    return false
  })
}
