// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clearComposerDrafts } from '../components/agent/panel/composerDrafts'
import { activeTeam, setActiveTeam } from '../lib/analytics'
import { clearPhrases, PHRASES_KEY } from '../mexerica/phrase-complete/store'

import { readLocalStorage, writeLocalStorage } from './localStorage'

// These stores live only in localStorage, so a copy restores them whole.
const KEPT = ['nuphos.agent.composerDrafts.v1', PHRASES_KEY]

/**
 * What this window keeps of the account it signs out of: drafts and the active
 * team. Runs before the main process signs out,
 * which reloads every window. Returns how to put it all back if that sign-out
 * fails and the account stays signed in.
 */
export function signOutLocally(): () => void {
  // Best effort, like the stores themselves: storage that throws never blocks a sign-out.
  const kept = KEPT.map((key) => [key, readLocalStorage(key)] as const)
  const team = activeTeam()

  clearComposerDrafts()
  clearPhrases()
  setActiveTeam(null)

  return () => {
    for (const [key, value] of kept) if (value !== null) writeLocalStorage(key, value)
    setActiveTeam(team)
  }
}
