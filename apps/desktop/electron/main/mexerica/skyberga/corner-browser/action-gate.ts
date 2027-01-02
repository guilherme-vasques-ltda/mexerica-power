import { CORNER_SEND_SETTLE_MS } from '../../../../../shared/mexerica/skyberga-corner.ts'
import type { CornerBrowserAction } from '../../../../../shared/mexerica/skyberga-corner.ts'

const PASSIVE = new Set(['pause', 'stop', 'close', 'expand', 'shrink'])

export function cornerActionGate(
  action: CornerBrowserAction,
  focused: boolean,
  shownFor: number,
  appActive: boolean,
) {
  if (action.type === 'answer') {
    if (!action.yes) return 'allow'
    if (shownFor < CORNER_SEND_SETTLE_MS) return 'ignore'

    return focused && appActive ? 'allow' : 'focus-required'
  }

  return focused || PASSIVE.has(action.type) ? 'allow' : 'ignore'
}
