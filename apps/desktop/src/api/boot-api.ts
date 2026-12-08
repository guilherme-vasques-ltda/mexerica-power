// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AccountSummary, AuthStatus, UserInfo } from '../types/team.ts'

export type BootState = {
  status: AuthStatus
  accounts: AccountSummary[]
  cached: boolean
  firstLaunch: boolean
}

export type WindowBootApi = {
  bootState?(): Promise<BootState>
  onAuthUserUpdated?(cb: (user: UserInfo) => void): () => void
}

export const bootApi = {
  bootState: (): Promise<BootState | null> => window.api.bootState?.() ?? Promise.resolve(null),
  onAuthUserUpdated: (cb: (user: UserInfo) => void): (() => void) =>
    window.api.onAuthUserUpdated?.(cb) ?? (() => {}),
}
