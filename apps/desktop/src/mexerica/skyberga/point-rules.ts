import type { SessionSnapshot } from './bridge.ts'
import type { BarWiring } from './PointHelp'

/** Whether the person may start pointing now, never beside something that waits for an answer. */
export function canPoint(
  { update, onPoint }: Pick<BarWiring, 'update' | 'onPoint'>,
  state?: SessionSnapshot['state'],
) {
  return (
    Boolean(onPoint) &&
    !update.needs &&
    !update.ending &&
    !update.saved &&
    (state === 'idle' || state === 'error' || state === 'paused_human')
  )
}
