import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { callbackUri } from '../google-calendar/availability'
import { sealAvailable } from '../google-calendar/seal'

export const TODOIST_CALLBACK_PATH = '/mexerica/todoist/oauth/callback'

export const todoistCallbackUri = () => callbackUri(TODOIST_CALLBACK_PATH)

/**
 * Whether people on this server may connect Todoist now: the switch is on, the key that seals the
 * calendars' secrets is set (Todoist's tokens are sealed with it) and the server has a public
 * https address for Todoist to return to.
 */
export function todoistAvailable(): boolean {
  return config.mexericaTodoist.enabled && sealAvailable() && todoistCallbackUri() !== null
}

export function requireTodoist(): void {
  if (!todoistAvailable()) {
    throw new AppError(404, 'todoist_unavailable', 'Todoist is not available on this server')
  }
}
