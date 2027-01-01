import { api } from '../api'
import { t } from '../i18n'
import { announceSignIn } from '../mexerica/sign-in/otherWindows'

import { requestAddAccount, switchToAccount } from './accounts'
import { reloadForNextAccount } from './leaveAccount'

import type { AccountSummary } from '../types'

// A meeting that could not be put away refuses the reload, and says so.
const reloadHere = (): void =>
  void reloadForNextAccount().then((done) => {
    if (!done) window.location.reload()
  })

/**
 * Switches this app to `account`. Leaving a signed-in account reloads every
 * window from the main process; from the sign-in screen there is none to
 * leave, so this window reloads itself into the account. `null` when a window has
 * work not saved, which it says itself.
 */
export async function chooseAccount(
  account: AccountSummary,
  from: 'menu' | 'signIn',
): Promise<'switched' | 'signInAgain' | null> {
  if (from === 'menu' && !(await api.authMayLeave())) return null
  const outcome = await switchToAccount(
    account,
    (name) => t('Sign in to {name} again.', { name }),
    {
      switchAccount: api.authSwitchAccount,
      requestAddAccount,
      currentApi: api.atlasGetApiUrl,
      moveTo: api.appSetApiEndpoint,
      reload: reloadHere,
    },
  )

  if (outcome === 'switched' && from === 'signIn') {
    announceSignIn()
    reloadHere()
  }

  return outcome
}
