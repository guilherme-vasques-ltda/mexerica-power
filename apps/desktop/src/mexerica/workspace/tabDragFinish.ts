// Original code for Mexerica (MEP-2632).
import type { TabDropPlacement } from '../../app/workspace/tabs/tabsTypes'
import type { TabDropTarget, TabPointerDrag } from '../../app/workspace/tabs/useTabDragPreview'

export type TabDragOutcome = 'confirm' | 'cancel'

/** A release saves only when the active gesture is already dragging onto another tab. */
export function tabDragSave(
  outcome: TabDragOutcome,
  drag: TabPointerDrag,
  target: TabDropTarget,
): { id: string; targetId: string; placement: TabDropPlacement } | null {
  if (outcome !== 'confirm' || !drag.dragging || !target || target.id === drag.id) return null

  return { id: drag.id, targetId: target.id, placement: target.placement }
}
