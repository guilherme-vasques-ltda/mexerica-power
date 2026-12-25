// Leaving an account, for the pages. A change somebody asks for starts only once no window has work
// it would lose; one nobody asked for keeps that work for its owner before the next account's page.

import { api } from '../api'
import { putMeetingAway } from '../mexerica/meetings/meetingOwner'

import { leaveStorageAccount } from './accountStorage'

/**
 * Reloads this window for the account now in use, with nothing of the one it showed. False when a
 * meeting could not be put away: it stays in this page, which shows it to nobody else.
 */
export async function reloadForNextAccount(): Promise<boolean> {
  try {
    await putMeetingAway()
  } catch {
    return false
  }
  leaveStorageAccount()
  window.location.reload()

  return true
}

/** Tells this page when it still shows an account that is no longer the one in use. */
export const followLeftAccount = (): (() => void) =>
  api.onAccountLeft(() => void reloadForNextAccount())
