// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { authSession } from '../../../auth-session.ts'
import { jevKeyAccount, providerModel } from './decision-http.ts'
import { geminiBase, testTypeSafeConnection } from './decision-providers.ts'
import type { TokenStore } from '../../../auth/token-store.ts'
import type {
  JevKeySource,
  OpenRouterDecisionModel,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { WebContents } from 'electron'
import type { OpenCredentialDialog } from './credential-window.ts'

type DecisionKey = { source: JevKeySource; openrouterModel: OpenRouterDecisionModel }

export const keyDialog =
  (keychain: TokenStore, open: OpenCredentialDialog, probe = testTypeSafeConnection) =>
  async (
    sender: WebContents,
    { source, openrouterModel }: DecisionKey,
    revoke: () => Promise<void>,
    current: () => boolean,
  ) => {
    if (!current()) return false
    const account = jevKeyAccount(source)
    const existing = await keychain.get(account)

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
      slot: source,
      ending,
      current,
      async test(key, signal) {
        const result = await probe(key, fetch, source, {
          openrouterModel,
          geminiBase: geminiBase(),
          signal,
        })

        return result.ok && result.model === providerModel(source, openrouterModel)
      },
      save: (key, valid) => commit(() => keychain.set(account, key), valid),
      ...(existing ? { remove: (valid) => commit(() => keychain.delete(account), valid) } : {}),
    })
  }

export const scopedKeyDialog =
  (manageKey: ReturnType<typeof keyDialog>, accountOf: () => string, enabled: boolean) =>
  async (
    sender: WebContents,
    key: DecisionKey,
    revoke: () => Promise<void>,
    current: () => boolean,
  ) => {
    if (!enabled) return false
    const account = accountOf()
    const { signal } = authSession.context()

    return manageKey(
      sender,
      key,
      revoke,
      () => !signal?.aborted && current() && accountOf() === account,
    )
  }
