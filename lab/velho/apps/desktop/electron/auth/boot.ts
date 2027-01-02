// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { authSession } from '../auth-session.ts'
import { isValidUserInfo } from '../auth-status.ts'

import { listAccountConfigs, readConfig } from './config.ts'
import { status as probeAuthStatus } from './me.ts'

import type { AuthSession } from '../auth-session.ts'
import type { AuthStatus, UserInfo } from '../auth-status.ts'
import type { AccountSummary } from './accounts.ts'
import type { Config } from './config.ts'

export type BootState = {
  status: AuthStatus
  accounts: AccountSummary[]
  cached: boolean
  firstLaunch: boolean
}

export type BootDeps = {
  readConfig: () => Promise<Config>
  listAccounts: () => Promise<AccountSummary[]>
  status: () => Promise<AuthStatus>
  session: AuthSession
  claimFirstLaunch: () => boolean
  onUserUpdated: (user: UserInfo) => void
}

function sameUserInfo(a: UserInfo, b: UserInfo): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.email === b.email &&
    a.username === b.username &&
    a.avatarURL === b.avatarURL &&
    a.review?.status === b.review?.status &&
    a.review?.reason === b.review?.reason &&
    a.reviewsProfilePhotos === b.reviewsProfilePhotos &&
    a.language === b.language &&
    a.createdAt === b.createdAt
  )
}

export function createBootHandler(deps: BootDeps): () => Promise<BootState> {
  const refusedTokens = new Set<string>()
  const inFlight = new Set<string>()

  async function revalidate(
    tokenKey: string,
    cachedUser: UserInfo,
    expectedEpoch: number,
  ): Promise<void> {
    const flightKey = `${String(expectedEpoch)}\0${tokenKey}`

    if (inFlight.has(flightKey)) return
    inFlight.add(flightKey)
    try {
      const fresh = await deps.status()

      if (deps.session.context().epoch !== expectedEpoch) {
        // status() calls session.set(null, null) on invalid/refused, bumping epoch.
        // Record refused/invalid tokens so the reload triggered by account-leave.ts
        // awaits status() instead of optimistically logging in again in a loop.
        if (!fresh.loggedIn && deps.session.current() === null) {
          refusedTokens.add(tokenKey)
        }

        return
      }
      if (fresh.loggedIn) {
        refusedTokens.delete(tokenKey)
        if (!sameUserInfo(cachedUser, fresh.user)) {
          deps.onUserUpdated(fresh.user)
        }
      } else {
        refusedTokens.add(tokenKey)
      }
    } catch (err) {
      console.warn('[auth] background revalidation failed', err)
    } finally {
      inFlight.delete(flightKey)
    }
  }

  return async function boot(): Promise<BootState> {
    const firstLaunch = deps.claimFirstLaunch()
    const startEpoch = deps.session.context().epoch
    const [cfg, accounts] = await Promise.all([deps.readConfig(), deps.listAccounts()])

    if (!cfg.token || !cfg.api) {
      if (deps.session.context().epoch === startEpoch) {
        deps.session.set(null, null)
      }

      return { status: { loggedIn: false }, accounts, cached: false, firstLaunch }
    }

    const tokenKey = `${cfg.api}\0${cfg.token}`

    if (
      isValidUserInfo(cfg.userInfo) &&
      !refusedTokens.has(tokenKey) &&
      deps.session.context().epoch === startEpoch
    ) {
      deps.session.set(cfg.token, cfg.userInfo.id)
      const expectedEpoch = deps.session.context().epoch

      void revalidate(tokenKey, cfg.userInfo, expectedEpoch)

      return {
        status: { loggedIn: true, user: cfg.userInfo, token: cfg.token },
        accounts,
        cached: true,
        firstLaunch,
      }
    }

    const freshStatus = await deps.status()

    if (freshStatus.loggedIn) refusedTokens.delete(tokenKey)
    const freshAccounts = await deps.listAccounts()

    return { status: freshStatus, accounts: freshAccounts, cached: false, firstLaunch }
  }
}

export function createDefaultBootHandler(
  claimFirstLaunch: () => boolean,
  onUserUpdated: (user: UserInfo) => void,
): () => Promise<BootState> {
  return createBootHandler({
    readConfig,
    listAccounts: listAccountConfigs,
    status: () => probeAuthStatus(),
    session: authSession,
    claimFirstLaunch,
    onUserUpdated,
  })
}
