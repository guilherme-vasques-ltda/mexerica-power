import { clearComposerDrafts } from '../components/agent/panel/composerDrafts'
import { activeTeam, identifyUser, resetAnalytics, setActiveTeam, track } from '../lib/analytics'
import { clearBroadcastTerms } from '../mexerica/broadcast-mode/broadcastTermsStore'
import { clearPhrases, PHRASES_KEY } from '../mexerica/phrase-complete/store'

import { readLocalStorage, writeLocalStorage } from './localStorage'

import type { UserInfo } from '../types'

// These stores live only in localStorage, so a copy restores them whole.
const KEPT = ['nuphos.agent.composerDrafts.v1', PHRASES_KEY]

/**
 * What this window keeps of the account it signs out of: drafts, the terms it
 * hides while sharing the screen and the analytics identity. Runs before the main process signs out,
 * which reloads every window. Returns how to put it all back if that sign-out
 * fails and the account stays signed in.
 */
export function signOutLocally(everyAccount = false): (user: UserInfo) => void {
  // Best effort, like the stores themselves: storage that throws never blocks a sign-out.
  const kept = KEPT.map((key) => [key, readLocalStorage(key)] as const)
  const team = activeTeam()

  clearComposerDrafts()
  clearPhrases()
  const restoreTerms = clearBroadcastTerms(everyAccount)

  track('logout')
  resetAnalytics()

  return (user) => {
    for (const [key, value] of kept) if (value !== null) writeLocalStorage(key, value)
    restoreTerms()
    identifyUser(user)
    setActiveTeam(team)
  }
}
