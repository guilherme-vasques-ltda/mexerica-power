// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { showsPage } from './recipient.ts'

import type { AxSnapshot } from './ax-resolver.ts'

const TAB = /^AX(?:RadioButton|TabButton)$/

/**
 * The window without what a browser changes on its own around the page. The list it offers to fill a
 * field with opens while a text is typed and closes by itself. Chrome adds the memory in use to the
 * name of a tab a moment after it loads: the tab is known by its number, so there its name is left
 * out.
 */
export function withoutBrowserChanges<S extends AxSnapshot>(snapshot: S): S {
  if (!snapshot.site || !showsPage(snapshot)) return snapshot
  const numbered = !!snapshot.tab && snapshot.bundleId !== 'com.apple.Safari'
  const page = new Set<number>()
  const offered = new Set<number>()
  const nodes = snapshot.nodes.flatMap((node) => {
    const { index, role, parent_index } = node
    const parent = parent_index ?? -1

    if (role === 'AXWebArea' || page.has(parent)) {
      page.add(index)

      return [node]
    }
    if (role === 'AXList' || offered.has(parent)) {
      offered.add(index)

      return []
    }

    return [numbered && TAB.test(role) ? { ...node, label: '', title: '', description: '' } : node]
  })

  return { ...snapshot, nodes }
}
