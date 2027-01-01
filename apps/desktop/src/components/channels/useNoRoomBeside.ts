// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useState } from 'react'

import { SUMMARY_MIN_WIDTH } from '../agent/summary/summaryPlacement'

import type { RefObject } from 'react'

const lastNarrow = new Map<number, boolean>()

/**
 * Whether the area `frameRef` fills has no room for the panel beside the transcript, measured
 * while the panel is closed too; undefined until measured. An open dock takes that room as well.
 * A chat switched to starts from the last chat's answer: the same pane, so the same room.
 */
export function useNoRoomBeside(
  frameRef: RefObject<HTMLElement | null>,
  docked: boolean,
  minWidth = SUMMARY_MIN_WIDTH,
) {
  const [narrow, setNarrow] = useState(lastNarrow.get(minWidth))

  useLayoutEffect(() => {
    const frame = frameRef.current

    if (!frame) return
    const update = () => {
      if (!frame.getClientRects().length) return
      const next = frame.offsetWidth < minWidth

      lastNarrow.set(minWidth, next)
      setNarrow(next)
    }
    const observer = new ResizeObserver(update)

    update()
    observer.observe(frame)

    return () => observer.disconnect()
  }, [frameRef, minWidth])

  return narrow === undefined ? undefined : docked || narrow
}
