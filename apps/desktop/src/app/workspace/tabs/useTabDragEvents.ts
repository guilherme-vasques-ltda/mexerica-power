// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef } from 'react'

import { tabDragSave } from '../../../mexerica/workspace/tabDragFinish'

import type { TabDropPlacement } from './tabsTypes'
import type { TabDropTarget, TabPointerDrag } from './useTabDragPreview'
import type { TabDragOutcome } from '../../../mexerica/workspace/tabDragFinish'
import type {
  Dispatch,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  PointerEvent as ReactPointerEvent,
  SetStateAction,
} from 'react'

export function useTabDragEvents({
  onSelect,
  onReorder,
  tabRefs,
  setDraggingTabId,
  setDragOffsetX,
  setDragSlotWidth,
  setDropTarget,
  setTabDropSettling,
  resolveTabDropTarget,
  dropTargetRef,
  tabPointerDragRef,
  suppressTabClickRef,
  tabDropSettlingFrameRef,
  clearTabDragState,
}: {
  onSelect: (id: string) => void
  onReorder: (tabId: string, targetTabId: string, placement: TabDropPlacement) => void
  tabRefs: MutableRefObject<Map<string, HTMLDivElement>>
  setDraggingTabId: Dispatch<SetStateAction<string | null>>
  setDragOffsetX: Dispatch<SetStateAction<number>>
  setDragSlotWidth: Dispatch<SetStateAction<number>>
  setDropTarget: Dispatch<SetStateAction<TabDropTarget>>
  setTabDropSettling: Dispatch<SetStateAction<boolean>>
  resolveTabDropTarget: (
    clientX: number,
    clientY: number,
    sourceTabId: string,
    dragOffset: number,
  ) => TabDropTarget
  dropTargetRef: MutableRefObject<TabDropTarget>
  tabPointerDragRef: MutableRefObject<TabPointerDrag | null>
  suppressTabClickRef: MutableRefObject<string | null>
  tabDropSettlingFrameRef: MutableRefObject<number | null>
  clearTabDragState: () => void
}) {
  const listenRef = useRef<() => void>(() => {})
  const cancelRef = useRef<() => void>(() => {})

  useEffect(() => {
    let bound = false

    const updateDrag = (clientX: number, clientY: number) => {
      const drag = tabPointerDragRef.current

      if (!drag) return false

      const distance = Math.hypot(clientX - drag.startX, clientY - drag.startY)

      if (!drag.dragging && distance < 6) return false

      if (!drag.dragging) {
        drag.dragging = true
        onSelect(drag.id)
        setDraggingTabId(drag.id)
        const rect = tabRefs.current.get(drag.id)?.getBoundingClientRect()

        setDragSlotWidth(rect?.width ?? 0)
      }
      setDragOffsetX(clientX - drag.startX)

      const nextTarget = resolveTabDropTarget(clientX, clientY, drag.id, clientX - drag.startX)

      // Keep the ref in lockstep with the computed target synchronously. The
      // dropTarget→ref sync effect runs after render, so a quick pointer-up
      // firing before that commit would otherwise read a stale target during
      // finish.
      dropTargetRef.current = nextTarget
      setDropTarget((prev) =>
        prev?.id === nextTarget?.id && prev?.placement === nextTarget?.placement
          ? prev
          : nextTarget,
      )

      return true
    }

    const clearSettle = () => {
      if (tabDropSettlingFrameRef.current !== null) {
        window.cancelAnimationFrame(tabDropSettlingFrameRef.current)
        tabDropSettlingFrameRef.current = null
      }
      setTabDropSettling(false)
    }

    const suppressClick = (id: string, swallow: boolean) => {
      suppressTabClickRef.current = id
      window.setTimeout(() => {
        if (suppressTabClickRef.current === id) suppressTabClickRef.current = null
      }, 200)
      if (!swallow) return
      const swallowClick = (event: MouseEvent) => {
        event.preventDefault()
        event.stopPropagation()
        window.removeEventListener('click', swallowClick, true)
      }

      window.addEventListener('click', swallowClick, true)
      window.setTimeout(() => window.removeEventListener('click', swallowClick, true), 200)
    }

    const settle = () => {
      clearSettle()
      setTabDropSettling(true)
      tabDropSettlingFrameRef.current = window.requestAnimationFrame(() => {
        tabDropSettlingFrameRef.current = window.requestAnimationFrame(() => {
          setTabDropSettling(false)
          tabDropSettlingFrameRef.current = null
        })
      })
    }

    // One ending for confirm and cancel. Clearing the gesture ref first makes a
    // repeated pointerup, a following mouseup, or a cancel after release a no-op.
    const end = (outcome: TabDragOutcome) => {
      const drag = tabPointerDragRef.current

      if (!drag) return
      tabPointerDragRef.current = null
      const target = dropTargetRef.current

      dropTargetRef.current = null
      const save = tabDragSave(outcome, drag, target)

      if (save) onReorder(save.id, save.targetId, save.placement)
      if (drag.dragging) {
        suppressClick(drag.id, outcome === 'cancel')
        if (outcome === 'confirm') settle()
        else clearSettle()
      } else clearSettle()
      clearTabDragState()
      quiet()
    }

    cancelRef.current = () => end('cancel')

    const handlePointerMove = (event: PointerEvent) => {
      const drag = tabPointerDragRef.current

      if (drag?.source !== 'pointer' || event.pointerId !== drag.pointerId) return
      if (updateDrag(event.clientX, event.clientY)) event.preventDefault()
    }
    const handlePointerUp = (event: PointerEvent) => {
      const drag = tabPointerDragRef.current

      if (drag?.source !== 'pointer' || event.pointerId !== drag.pointerId) return
      end('confirm')
    }
    const handlePointerCancel = (event: PointerEvent) => {
      const drag = tabPointerDragRef.current

      if (drag?.source !== 'pointer' || event.pointerId !== drag.pointerId) return
      end('cancel')
    }
    const handleMouseMove = (event: MouseEvent) => {
      const drag = tabPointerDragRef.current

      if (drag?.source !== 'mouse') return
      if (updateDrag(event.clientX, event.clientY)) event.preventDefault()
    }
    const handleMouseUp = () => {
      const drag = tabPointerDragRef.current

      if (drag?.source !== 'mouse') return
      end('confirm')
    }
    const handleBlur = () => end('cancel')
    const handleHide = () => {
      if (document.hidden || document.visibilityState === 'hidden') end('cancel')
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat || !tabPointerDragRef.current?.dragging) return
      event.preventDefault()
      event.stopPropagation()
      end('cancel')
    }
    const listen = () => {
      if (bound) return
      bound = true
      window.addEventListener('pointermove', handlePointerMove, { passive: false })
      window.addEventListener('pointerup', handlePointerUp)
      window.addEventListener('pointercancel', handlePointerCancel)
      window.addEventListener('mousemove', handleMouseMove, { passive: false })
      window.addEventListener('mouseup', handleMouseUp)
      window.addEventListener('blur', handleBlur)
      document.addEventListener('visibilitychange', handleHide)
      window.addEventListener('keydown', handleKey, true)
    }
    const quiet = () => {
      if (!bound) return
      bound = false
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
      window.removeEventListener('blur', handleBlur)
      document.removeEventListener('visibilitychange', handleHide)
      window.removeEventListener('keydown', handleKey, true)
    }

    listenRef.current = listen
    listen()

    return () => {
      quiet()
      // A dependency change (new tabs mid-drag) rebinds listeners. That is not
      // unmount: the gesture ref stays so the next move still belongs to it.
      // A successful drop calls onReorder → new tabs → this effect is torn
      // down before the pending settle frame can fire. Reset it here so the
      // flag cannot stick and disable every tab transition.
      if (tabDropSettlingFrameRef.current !== null) {
        window.cancelAnimationFrame(tabDropSettlingFrameRef.current)
        tabDropSettlingFrameRef.current = null
        setTabDropSettling(false)
      }
    }
  }, [
    clearTabDragState,
    dropTargetRef,
    onReorder,
    onSelect,
    resolveTabDropTarget,
    setDragOffsetX,
    setDragSlotWidth,
    setDraggingTabId,
    setDropTarget,
    setTabDropSettling,
    suppressTabClickRef,
    tabDropSettlingFrameRef,
    tabPointerDragRef,
    tabRefs,
  ])

  // Empty deps: this cleanup is unmount, not a dependency refresh.
  useEffect(() => () => cancelRef.current(), [])

  const handleTabPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, tabId: string) => {
      if (event.button !== 0) return
      listenRef.current()
      event.currentTarget.setPointerCapture(event.pointerId)
      tabPointerDragRef.current = {
        id: tabId,
        pointerId: event.pointerId,
        source: 'pointer',
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
      }
    },
    [tabPointerDragRef],
  )

  const handleTabMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>, tabId: string) => {
      if (event.button !== 0) return
      if (tabPointerDragRef.current?.source === 'pointer') return
      listenRef.current()
      tabPointerDragRef.current = {
        id: tabId,
        pointerId: null,
        source: 'mouse',
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
      }
    },
    [tabPointerDragRef],
  )

  return { handleTabPointerDown, handleTabMouseDown }
}
