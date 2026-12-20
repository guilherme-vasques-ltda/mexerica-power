// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { authSession } from '../../../auth-session.ts'
import { TYPESAFE_KEY_ACCOUNT, testTypeSafeConnection } from './decision-providers.ts'
import type { TokenStore } from '../../../auth/token-store.ts'
import type { WebContents } from 'electron'
import type { OpenCredentialDialog } from './credential-window.ts'

export const keyDialog =
  (keychain: TokenStore, open: OpenCredentialDialog, probe = testTypeSafeConnection) =>
  async (sender: WebContents, revoke: () => Promise<void>, current: () => boolean) => {
    if (!current()) return false
    const existing = await keychain.get(TYPESAFE_KEY_ACCOUNT)

    if (!current()) return false
    const ending = existing
      ? existing.length >= 8
        ? `•••• ${existing.slice(-4)}`
        : '••••'
      : undefined
    const commit = async (change: () => Promise<void>, valid: () => boolean) => {
      if (!valid()) return false
      await revoke()
      if (!valid()) return false
      await change()

      return true
    }

    return open(sender, {
      slot: 'byok',
      ending,
      current,
      async test(key, signal) {
        const result = await probe(key, fetch, 'byok', { signal })

        return result.ok && result.model === JEV_MODELS.byok
      },
      save: (key, valid) => commit(() => keychain.set(TYPESAFE_KEY_ACCOUNT, key), valid),
      ...(existing
        ? { remove: (valid) => commit(() => keychain.delete(TYPESAFE_KEY_ACCOUNT), valid) }
        : {}),
    })
  }

export const scopedKeyDialog =
  (manageKey: ReturnType<typeof keyDialog>, accountOf: () => string, enabled: boolean) =>
  async (revoke: () => Promise<void>, current: () => boolean, sender: WebContents) => {
    if (!enabled) return false
    const account = accountOf()
    const { signal } = authSession.context()

    return manageKey(sender, revoke, () => !signal?.aborted && current() && accountOf() === account)
  }
