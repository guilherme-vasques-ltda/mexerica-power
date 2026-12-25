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
  /** Whether no window has work an account change would lose; one that has says so itself. */
  authMayLeave?(): Promise<boolean>
  /** Another account is in use, and this page stayed on the one before. */
  onAccountLeft?(cb: () => void): () => void
}

export const bootApi = {
  bootState: (): Promise<BootState | null> => window.api.bootState?.() ?? Promise.resolve(null),
  onAuthUserUpdated: (cb: (user: UserInfo) => void): (() => void) =>
    window.api.onAuthUserUpdated?.(cb) ?? (() => {}),
  authMayLeave: (): Promise<boolean> => window.api.authMayLeave?.() ?? Promise.resolve(true),
  onAccountLeft: (cb: () => void): (() => void) => window.api.onAccountLeft?.(cb) ?? (() => {}),
}
