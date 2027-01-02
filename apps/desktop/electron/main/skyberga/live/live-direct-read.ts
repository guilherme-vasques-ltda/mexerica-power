// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A step that names no control of the window, as Live and the Bot ask for it.
import { isMenuPath, shortcutOf } from '../../mexerica/skyberga/live-keys.ts'

import type { LiveDirectStep } from '../../mexerica/skyberga/live-direct-step.ts'

export const DIRECT_ACTIONS = [
  'keys',
  'menu',
  'window_scroll',
  'open_app',
  'switch_app',
  'switch_window',
  'open_url',
] as const

export const plain = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= max &&
  !Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)

/** Null when it is malformed. */
export function directStepOf(value: Record<string, unknown>): LiveDirectStep | null {
  const { action, keys, menu, app, window, url, direction, amount = 3 } = value
  const only = (...extra: string[]) =>
    Object.keys(value).every((key) => key === 'action' || extra.includes(key))

  if (action === 'keys' && only('keys')) {
    const shortcut = shortcutOf(keys)

    return shortcut === null ? null : { action, keys: shortcut }
  }
  if (action === 'menu' && only('menu') && isMenuPath(menu)) return { action, menu }
  if (
    action === 'window_scroll' &&
    only('direction', 'amount') &&
    (direction === 'up' || direction === 'down') &&
    Number.isInteger(amount) &&
    (amount as number) >= 1 &&
    (amount as number) <= 10
  )
    return { action, direction, amount: amount as number }
  if ((action === 'open_app' || action === 'switch_app') && only('app') && plain(app, 120))
    return { action, app }
  if (action === 'switch_window' && only('window') && plain(window, 160)) return { action, window }
  if (action === 'open_url' && only('url') && plain(url, 2048)) return { action, url }

  return null
}
