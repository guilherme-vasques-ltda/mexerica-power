import type { CornerBrowserAction } from '../../../../../shared/mexerica/skyberga-corner.ts'

const PASSIVE = new Set(['pause', 'stop', 'close', 'expand', 'shrink'])

export function cornerActionGate(action: CornerBrowserAction, focused: boolean) {
  if (action.type === 'answer') return !action.yes || focused ? 'allow' : 'focus-required'

  return focused || PASSIVE.has(action.type) ? 'allow' : 'ignore'
}
