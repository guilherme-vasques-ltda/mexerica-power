// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A view outside Settings (a chat) opens one connection's own page, kept in memory once.
import { requestSettingsSection } from '../settings-link/openSettings'

import { CONNECT_AI_SECTION } from './settings-nav'

let waiting: string | undefined

/** Opens Settings on the page of one connection, by its instance id. */
export function openConnection(instanceId: string) {
  waiting = instanceId
  requestSettingsSection(CONNECT_AI_SECTION)
}

/** The page of the connection a chat asked to open, handed over once. */
export function takeConnectionOpening() {
  const detail = waiting

  waiting = undefined

  return detail ? { detail } : undefined
}
