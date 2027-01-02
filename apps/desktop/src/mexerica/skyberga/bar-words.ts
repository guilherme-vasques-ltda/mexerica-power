import type { SessionSnapshot } from './bridge.ts'
import type { BarKey } from './copy.bar.ts'

// What each action is called in the bar.
type Acting = Extract<SessionSnapshot, { state: 'acting' }>['action']
export const DOING: Record<Acting, BarKey> = {
  show: 'Showing',
  click: 'Clicking',
  type_text: 'Typing',
  scroll: 'Scrolling',
  get_browser_state: 'Reading',
  browser_click: 'Clicking',
  browser_type: 'Typing',
  browser_navigate: 'Opening',
}
