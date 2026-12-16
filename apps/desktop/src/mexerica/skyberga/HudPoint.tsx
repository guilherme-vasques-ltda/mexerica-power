import clsx from 'clsx'

import { PointPins } from './PointPins'
import { PointReplyCard } from './PointReplyCard'
import { POINT_FRAME } from './PointShell'

import type { PointExtras } from './usePointExtras.ts'

/**
 * What Point and Ask 1.1 adds above the panel: the pinned targets on their own when no crop
 * card is there to hold them, and the answer with its actions. With neither, nothing is drawn.
 */
export function HudPoint({
  point,
  standalone,
  now,
}: {
  point: PointExtras
  /** No crop card is open: the targets are shown here instead of inside it. */
  standalone: boolean
  now: () => number
}) {
  const { pins, reply } = point

  return (
    <>
      {standalone && (pins.pins.length > 0 || pins.dragRegion) && (
        <div data-point-pins className={clsx(POINT_FRAME, 'w-full')}>
          <PointPins {...pins} now={now} />
        </div>
      )}
      {reply && (
        <PointReplyCard key={reply.id} reply={reply} mode={point.mode} onAction={point.act} />
      )}
    </>
  )
}
