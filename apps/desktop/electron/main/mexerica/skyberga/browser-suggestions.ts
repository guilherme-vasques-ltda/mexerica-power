// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { showsPage } from './recipient.ts'

import type { AxSnapshot } from './ax-resolver.ts'

/**
 * The window without what the browser itself offers to fill a field with. That list opens while a
 * text is typed and closes on its own, and is no part of the page.
 */
export function withoutSuggestions<S extends AxSnapshot>(snapshot: S): S {
  if (!snapshot.site || !showsPage(snapshot)) return snapshot
  const page = new Set<number>()
  const offered = new Set<number>()
  const nodes = snapshot.nodes.filter(({ index, role, parent_index }) => {
    const parent = parent_index ?? -1

    if (role === 'AXWebArea' || page.has(parent)) page.add(index)
    else if (role === 'AXList' || offered.has(parent)) offered.add(index)

    return !offered.has(index)
  })

  return offered.size ? { ...snapshot, nodes } : snapshot
}
