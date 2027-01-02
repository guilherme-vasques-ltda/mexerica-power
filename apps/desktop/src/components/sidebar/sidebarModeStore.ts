// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage.ts'

import type { SidebarPage } from './swipe-gesture'

const modes = new Map<string, SidebarPage>()
/** The list each team showed before its Inbox. */
const beforeInbox = new Map<string, SidebarPage>()
const listeners = new Set<() => void>()
const key = (teamId: string) => `nuphos.sidebar.mode.v2.${teamId}`

const accountKey = 'nuphos.sidebar.windowAccount'
let openingAccount = false

// Each window reloads on account changes. Compare within this window so a
// second window cannot consume the switch before this one sees it.
export function startSidebarAccount(account: string | null) {
  modes.clear()
  beforeInbox.clear()
  openingAccount = false
  try {
    const previous = sessionStorage.getItem(accountKey)

    sessionStorage.setItem(accountKey, account ?? '')
    openingAccount = account !== null && previous !== null && previous !== account
  } catch {
    /* Storage is optional. */
  }
}

export function sidebarMode(teamId: string, fallback: SidebarPage): SidebarPage {
  const current = modes.get(teamId)

  if (current !== undefined) return current
  // Both the navigation label and the sidebar read the selected team first.
  if (openingAccount && teamId) {
    openingAccount = false
    modes.set(teamId, 0)
    writeAccountStorage(key(teamId), '0')

    return 0
  }
  const saved = readAccountStorage(key(teamId))
  const page =
    saved === '0' || saved === '1' || saved === '2' ? (Number(saved) as SidebarPage) : fallback

  modes.set(teamId, page)

  return page
}

export function setSidebarMode(teamId: string, page: SidebarPage) {
  if (teamId) openingAccount = false
  const shown = modes.get(teamId)

  if (page === 2 && shown !== undefined && shown !== 2) beforeInbox.set(teamId, shown)
  modes.set(teamId, page)
  writeAccountStorage(key(teamId), String(page))
  for (const listener of listeners) listener()
}

/** Back to the list from before the Inbox, when the Inbox is what the sidebar shows. */
export function leaveInboxList(teamId: string) {
  if (modes.get(teamId) === 2) setSidebarMode(teamId, beforeInbox.get(teamId) ?? 0)
}

export function subscribeSidebarMode(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}
