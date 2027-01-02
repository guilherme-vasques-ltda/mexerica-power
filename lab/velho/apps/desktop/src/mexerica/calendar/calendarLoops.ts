// Loops (MEP-994) on the calendar grid: the next check of each running loop, as one event.
import { isOpen } from '../loops/contract.ts'

import type { LoopRow } from '../loops/contract.ts'

export type LoopOccurrence = {
  key: string
  loop: LoopRow
  start: Date
  status: 'scheduled'
  color: string
}

/** The id a loop takes among the calendar's sources, apart from any automation id. */
export const loopSourceId = (loop: Pick<LoopRow, 'id'>) => `loop:${loop.id}`

/** As the filters file a source: the loop's conversation is its destination. */
export const loopSourceItems = (loops: readonly LoopRow[]) =>
  loops.map((loop) => ({ id: loopSourceId(loop), targetSessionId: loop.sessionId }))

/** The next check of each running loop that falls in [start, end); paused and ended loops have none. */
export function loopOccurrences(
  loops: readonly LoopRow[],
  start: Date,
  end: Date,
  colorOf: (loop: LoopRow) => string = (loop) => loopSourceId(loop),
): LoopOccurrence[] {
  return loops.flatMap((loop) => {
    if (!isOpen(loop) || loop.status !== 'active' || !loop.nextCheckAt) return []
    const at = new Date(loop.nextCheckAt)

    return at >= start && at < end
      ? [
          {
            key: loopSourceId(loop),
            loop,
            start: at,
            status: 'scheduled' as const,
            color: colorOf(loop),
          },
        ]
      : []
  })
}
