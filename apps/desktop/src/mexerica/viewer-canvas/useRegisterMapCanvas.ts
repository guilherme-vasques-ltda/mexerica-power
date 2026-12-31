import { useLayoutEffect } from 'react'

import { registerCanvas } from '../../activeCanvas'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'

import type { DiagramView } from '../../architecture/schema'

/** Tells the chat which map, view and step are open in the active tab. */
export function useRegisterMapCanvas(
  teamId: string,
  diagramId: string,
  view: DiagramView | undefined,
  nodeId: string | undefined,
) {
  const { isActive } = useWorkspaceTab()

  useLayoutEffect(() => {
    if (isActive && view) {
      return registerCanvas(teamId, { kind: 'map', diagramId, viewId: view.id, nodeId })
    }
  }, [isActive, teamId, diagramId, view, nodeId])
}
