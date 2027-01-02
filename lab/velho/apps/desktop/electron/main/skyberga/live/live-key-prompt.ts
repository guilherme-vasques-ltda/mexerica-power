// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { credentialServices } from '../../../../../../brand/credential-services.ts'
import { secureStorageEnabled } from '../../../auth/token-store.ts'
import { scopedItemName } from '../../mexerica/skyberga/byok-settings.ts'
import { CredentialStorageUnavailable } from '../../mexerica/skyberga/credential-flow.ts'
import { macKeyPresence } from '../../mexerica/skyberga/decision-credentials.ts'

import { geminiClientToken } from './gemini-live.ts'
import { liveAccounts, validLiveKey } from './live-provider.ts'
import { openaiClientSecret } from './openai-realtime.ts'

import type { LiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { OpenCredentialDialog } from '../../mexerica/skyberga/credential-window.ts'
import type { WebContents } from 'electron'

/** Whether this account, on this server, saved a Live key. Another account's item never counts. */
export async function liveKeyStatus(account: () => string) {
  const has = async (provider: LiveProvider) => {
    try {
      return (
        secureStorageEnabled() &&
        (await macKeyPresence(
          credentialServices.provider,
          scopedItemName(liveAccounts[provider], account()),
        ))
      )
    } catch {
      return false
    }
  }
  const [geminiLiveKeySaved, openaiRealtimeKeySaved] = await Promise.all([
    has('gemini_live'),
    has('openai_realtime'),
  ])

  return { geminiLiveKeySaved, openaiRealtimeKeySaved }
}

export async function testLiveKey(
  provider: LiveProvider,
  key: string,
  signal: AbortSignal,
  send = fetch,
) {
  const request = AbortSignal.any([signal, AbortSignal.timeout(5000)])
  const grant =
    provider === 'gemini_live'
      ? await geminiClientToken(key, request, send)
      : await openaiClientSecret(key, request, send)

  return !request.aborted && validLiveKey(grant.token)
}

/** The key the person already keeps in Connect your AI, read and copied only in main. */
export type ExistingProviderKeys = {
  hasExisting(source: 'gemini' | 'openai'): Promise<boolean>
  existingKey(source: 'gemini' | 'openai', current: () => boolean): Promise<string | null>
}

export function createLiveKeyPrompt(
  keychain: { set(account: string, value: string): Promise<void> },
  revoke: (provider: LiveProvider) => void,
  prompt: OpenCredentialDialog,
  probe = testLiveKey,
  existing?: ExistingProviderKeys,
) {
  return async (provider: unknown, trusted: () => boolean, sender: WebContents) => {
    if ((provider !== 'gemini_live' && provider !== 'openai_realtime') || !trusted())
      return { saved: false }
    const source = provider === 'gemini_live' ? 'gemini' : 'openai'
    const store = async (key: string, current: () => boolean) => {
      if (!validLiveKey(key) || !current()) return false
      revoke(provider)
      try {
        await keychain.set(liveAccounts[provider], key)
      } catch {
        throw new CredentialStorageUnavailable()
      }
      revoke(provider)

      return true
    }

    try {
      const reusable = (await existing?.hasExisting(source).catch(() => false)) === true
      const saved = await prompt(sender, {
        slot: provider,
        current: trusted,
        test: async (key, signal) => validLiveKey(key) && (await probe(provider, key, signal)),
        save: store,
        ...(reusable &&
          existing && {
            async reuse(current, signal) {
              const key = await existing.existingKey(source, current)

              return (
                key !== null &&
                validLiveKey(key) &&
                (await probe(provider, key, signal)) &&
                (await store(key, current))
              )
            },
          }),
      })

      return { saved: saved && trusted() }
    } catch {
      return { saved: false }
    }
  }
}
