import { useLayoutEffect } from 'react'

import { useWorkspacePane, WorkspacePaneContext } from '../../app/workspace/WorkspacePaneContext'

import type { ReactNode } from 'react'

/**
 * Hands `node` to the window's top bar, the second slot beside the sidebar
 * (`WorkspaceSplits`), the same way the active pane hands over its sidebar.
 * Returns whether there is a top bar to hand it to; outside a workspace pane
 * there is none, and the caller draws its own header as before.
 */
export function useTopBar(node: ReactNode): boolean {
  const pane = useWorkspacePane()
  const slot = pane?.topBar

  useLayoutEffect(() => {
    if (pane && slot)
      slot.show(<WorkspacePaneContext.Provider value={pane}>{node}</WorkspacePaneContext.Provider>)
  })
  useLayoutEffect(() => () => slot?.release(), [slot])

  return Boolean(slot)
}
