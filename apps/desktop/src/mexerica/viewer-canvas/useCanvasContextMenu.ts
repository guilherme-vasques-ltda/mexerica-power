import { useState } from 'react'

import type { useCanvasGraph } from '../../design/canvas/useCanvasGraph'
import type { Node } from '@xyflow/react'
import type { MouseEvent } from 'react'

/** The design canvas's right-click menu. A Viewer gets none, and a right-click selects nothing. */
export function useCanvasContextMenu(canEdit: boolean, graph: ReturnType<typeof useCanvasGraph>) {
  const [menu, setMenu] = useState<{ x: number; y: number; pane: boolean } | null>(null)

  return {
    menu,
    closeMenu: () => setMenu(null),
    onNodeContextMenu: (e: MouseEvent, node: Node) => {
      e.preventDefault()
      if (!canEdit) return
      if (!graph.selectedIds.has(node.id)) graph.selectOnly([node.id])
      setMenu({ x: e.clientX, y: e.clientY, pane: false })
    },
    onPaneContextMenu: (e: MouseEvent | globalThis.MouseEvent) => {
      e.preventDefault()
      if (canEdit) setMenu({ x: e.clientX, y: e.clientY, pane: true })
    },
  }
}
