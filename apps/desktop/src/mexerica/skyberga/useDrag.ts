// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import type { BarMove } from '../../../../../packages/skyberga/src/bar.ts'
import type { MouseEvent, PointerEvent } from 'react'

/** Moving less than this is a click, or half of a double click. */
const DRAG_PX = 4
/** What has a use of its own. The words open the pill with a click and still drag it. */
const CONTROLS = 'button:not([data-bar-say]), input, a'

/** Dragging: the page tells main when it starts, moves and ends, and main follows the pointer. */
export function useDrag(onMove: (move: BarMove) => void) {
  const from = useRef<{ x: number; y: number; moving: boolean } | null>(null)
  const dragged = useRef(false)
  const end = () => {
    if (from.current?.moving) onMove('end')
    from.current = null
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      dragged.current = false
      if (event.button !== 0 || (event.target as Element).closest(CONTROLS)) return
      from.current = { x: event.screenX, y: event.screenY, moving: false }
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = from.current

      if (!start) return
      if (!start.moving) {
        if (Math.hypot(event.screenX - start.x, event.screenY - start.y) < DRAG_PX) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.moving = true
        dragged.current = true
        onMove('start')
      }
      onMove('move')
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onClickCapture(event: MouseEvent) {
      // Letting go after a drag is not a click on the words.
      if (dragged.current) event.stopPropagation()
      dragged.current = false
    },
    onDoubleClick(event: { target: EventTarget }) {
      if (!(event.target as Element).closest(CONTROLS)) onMove('home')
    },
  }
}
