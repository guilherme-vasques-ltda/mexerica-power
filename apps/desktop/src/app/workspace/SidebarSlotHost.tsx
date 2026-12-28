// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useSyncExternalStore } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { CompanionContext } from '../../mexerica/berga/companion'
import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'

import { WorkspacePaneContext } from './WorkspacePaneContext'
import { WorkspaceSidebarPanel } from './WorkspaceSidebarPanel'

import type { SidebarSlot } from './sidebarSlot'
import type { WorkspaceController } from './useWorkspaceController'
import type { WorkspacePaneValue } from './WorkspacePaneContext'
import type { UserInfo } from '../../types'

/** Renders whatever sidebar the active pane handed over; only this re-renders on a hand-off. */
export function SidebarSlotHost({ slot }: { slot: SidebarSlot }) {
  const node = useSyncExternalStore(slot.subscribe, slot.current, slot.current)

  return (
    <PanelErrorBoundary panel="sidebar" variant="compact" className="w-[240px]">
      {node}
    </PanelErrorBoundary>
  )
}

/**
 * Hands this pane's sidebar to the window's one sidebar while the pane is
 * active, with the contexts it had when it was portaled from here.
 */
export function ActivePaneSidebar({
  pane,
  ws,
  user,
}: {
  pane: WorkspacePaneValue
  ws: WorkspaceController
  user: UserInfo
}) {
  const node = (
    <PanelErrorBoundary
      panel="sidebar"
      variant="compact"
      className="w-[240px]"
      resetKey={`${pane.paneId}:${ws.scope?.teamId ?? ''}:${ws.sidebarActive}:${ws.selectedSessionId ?? ''}`}
    >
      <WorkspacePaneContext.Provider value={pane}>
        <ChatLinkMenuContext.Provider value={ws.chatLinkMenuActions}>
          <CompanionContext.Provider value={ws.companion}>
            <WorkspaceSidebarPanel ws={ws} user={user} />
          </CompanionContext.Provider>
        </ChatLinkMenuContext.Provider>
      </WorkspacePaneContext.Provider>
    </PanelErrorBoundary>
  )

  useLayoutEffect(() => {
    pane.sidebar.show(node)
  })
  useLayoutEffect(() => () => pane.sidebar.release(), [pane.sidebar])

  return null
}
