// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who this window signs in as, read once per page load. Every account change
// reloads every window (electron/main/account-leave.ts), so nothing here has
// to be refetched, invalidated or cancelled: the next account is the next page.

import { api } from '../api'
import { claimComposerDrafts } from '../components/agent/panel/composerDrafts'
import { startSidebarAccount } from '../components/sidebar/sidebarModeStore'

import { keepBroadcastTermsOf } from '../mexerica/broadcast-mode/broadcastTermsStore'
import { dropSignedOutDrafts } from '../mexerica/drive/leftDrafts'
import { keepOnlyAccounts } from '../mexerica/opening/kept'
import { returnKeptMeeting } from '../mexerica/meetings/meetingOwner'
import { claimAnswerDrafts } from '../mexerica/question-drafts/kept'
import { claimUnsavedText } from '../mexerica/unsaved-text/kept'
import { rememberAccounts } from '../mexerica/whats-new/seen'

import { readLocalStorage, writeLocalStorage } from './localStorage'
import { setStorageAccount, showsUser } from './accountStorage'
import { reloadForNextAccount } from './leaveAccount'

import type { AccountSummary, UserInfo } from '../types'

export type AuthState =
  { status: 'anonymous'; accounts: AccountSummary[] } | { status: 'authenticated'; user: UserInfo }

/** The accounts signed in on this computer; none if the list cannot be read. */
function readAccounts(): Promise<AccountSummary[]> {
  return api.authListAccounts().catch(() => [])
}

function enterWithAccounts(user: UserInfo, accounts: AccountSummary[]): AuthState {
  // Without the list, state is still kept apart: under the user, never unscoped.
  const listed = accounts.find((a) => a.active && a.key.startsWith(`${user.id}@`))?.key
  const account = listed ?? `${user.id}@unlisted`

  setStorageAccount(account)
  if (listed) {
    const keys = accounts.map((a) => a.key)

    keepBroadcastTermsOf(keys)
    keepOnlyAccounts(keys)
  }
  startSidebarAccount(account)
  claimComposerDrafts(user.id)
  claimAnswerDrafts(user.id)
  claimUnsavedText(user.id)
  dropSignedOutDrafts()
  void returnKeptMeeting(user.id)

  return { status: 'authenticated', user }
}

/**
 * Makes `user` the one this page shows. The account's key is settled before
 * the workspace reads anything stored for it.
 */
export async function enterAs(user: UserInfo): Promise<AuthState> {
  // This page showed somebody else until the server ended their sign-in.
  if (!showsUser(user.id) && (await reloadForNextAccount()))
    return { status: 'anonymous', accounts: [] }

  return enterWithAccounts(user, await readAccounts())
}

/** Nobody is in use: what an account that left kept goes, also when it was the only one. */
function enterNobody(accounts: AccountSummary[]): AuthState {
  keepOnlyAccounts(accounts.map((a) => a.key))
  startSidebarAccount(null)
  dropSignedOutDrafts()

  return { status: 'anonymous', accounts }
}

async function readStartup(): Promise<AuthState> {
  const boot = await api.bootState().catch(() => null)

  if (boot) {
    if (boot.firstLaunch) {
      if (readLocalStorage('atlas.theme') === null) {
        writeLocalStorage('atlas.theme', 'light')
        window.dispatchEvent(new Event('mexerica:first-theme'))
      }
      void import('../lib/firstLaunchIntro').then((m) => m.showFirstLaunchIntro())
    }
    const here = boot.accounts.map(({ key }) => key.slice(0, key.lastIndexOf('@')))

    rememberAccounts(boot.status.loggedIn ? [...here, boot.status.user.id] : here)
    if (boot.status.loggedIn) return enterWithAccounts(boot.status.user, boot.accounts)

    return enterNobody(boot.accounts)
  }

  const status = await api.authStatus().catch(() => ({ loggedIn: false }) as const)

  if (status.loggedIn) return enterAs(status.user)

  return enterNobody(await readAccounts())
}

let startup: Promise<AuthState> | null = null

/** The same promise for the page's lifetime, as `use()` needs. */
export function startupAuth(): Promise<AuthState> {
  startup ??= readStartup()

  return startup
}
