// Stands in for electron/auth/config.ts: who is signed in is asked of the page's own server,
// which holds the token.
import { setAccountSession } from './api-endpoint.ts'
import { API_ORIGIN, NO_TOKEN } from './api-origin.ts'
import { finishSignOut, noteSignOut, onSignOutElsewhere, signedOut } from './left-session.ts'
import { eraseOutbox } from './offline-outbox-store.ts'

import type { AccountSummary } from '../electron/auth/accounts.ts'
import type { UserInfo } from '../electron/auth-status.ts'
import type { Config } from '../electron/auth/config.ts'

let user: UserInfo | null | undefined

async function current(): Promise<UserInfo | null> {
  if (user !== undefined) return user
  if (signedOut()) {
    user = null
    finishSignOut()

    return null
  }
  const response = await fetch(`${API_ORIGIN}/auth/me`)

  user = response.ok ? ((await response.json()) as UserInfo) : null

  return user
}

export async function readConfig(): Promise<Config> {
  const userInfo = await current()

  return userInfo ? { token: NO_TOKEN, api: API_ORIGIN, userInfo } : {}
}

export function writeConfig(config: Config): Promise<void> {
  const previous = user

  user = config.token ? (config.userInfo ?? null) : null
  if (user) eraseOutbox(user.id)
  if (previous?.id !== user?.id) dispatchEvent(new Event('mexerica:account-changed'))
  setAccountSession(API_ORIGIN, user ? NO_TOKEN : null, user?.id ?? null)

  return Promise.resolve()
}

export const commitConfigIf = async <T>(
  isCurrent: () => boolean,
  task: (save: (config: Config) => Promise<void>) => Promise<T>,
): Promise<T | null> => (isCurrent() ? task(writeConfig) : null)

onSignOutElsewhere(() => void writeConfig({}))

export async function signOutConfig() {
  const was = await current()

  // A session the server already ended was forgotten before this: its person may come back.
  if (was) {
    eraseOutbox()
    noteSignOut()
  }
  await writeConfig({})

  return was ? { api: API_ORIGIN, token: NO_TOKEN } : null
}

export async function listAccountConfigs(): Promise<AccountSummary[]> {
  const userInfo = await current()

  return userInfo
    ? [{ key: `${userInfo.id}@${API_ORIGIN}`, api: API_ORIGIN, userInfo, active: true }]
    : []
}

export const forgetAllAccountConfigs = async () => {
  const ended = await signOutConfig()

  return ended ? [ended] : []
}
export const switchAccountConfig = () => Promise.resolve()
export const forgetAccountConfig = () => Promise.resolve(null)
export const accountCredentials = () => Promise.resolve(null)
export const parkAccountConfig = () => Promise.resolve()
