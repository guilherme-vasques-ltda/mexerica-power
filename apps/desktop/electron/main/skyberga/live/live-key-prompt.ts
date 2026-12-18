// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { credentialServices } from '../../../../../../brand/credential-services.ts'
import { secureStorageEnabled } from '../../../auth/token-store.ts'
import { macKeyPresence } from '../../mexerica/skyberga/decision-credentials.ts'
import { isLiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { liveAccounts, validLiveKey } from './live-provider.ts'
import { geminiClientToken } from './gemini-live.ts'
import { openaiClientSecret } from './openai-realtime.ts'
import type { LiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { WebContents } from 'electron'
import type { OpenCredentialDialog } from '../../mexerica/skyberga/credential-window.ts'

export async function liveKeyStatus() {
  const has = (provider: LiveProvider) =>
    secureStorageEnabled() &&
    macKeyPresence(credentialServices.provider, liveAccounts[provider]).catch(() => false)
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

export function createLiveKeyPrompt(
  keychain: { set(account: string, value: string): Promise<void> },
  revoke: (provider: LiveProvider) => void,
  prompt: OpenCredentialDialog,
  probe = testLiveKey,
) {
  return async (provider: unknown, trusted: () => boolean, sender: WebContents) => {
    if (!isLiveProvider(provider) || !trusted()) return { saved: false }
    try {
      const saved = await prompt(sender, {
        slot: provider,
        current: trusted,
        test: async (key, signal) => validLiveKey(key) && (await probe(provider, key, signal)),
        async save(key, current) {
          if (!validLiveKey(key) || !current()) return false
          revoke(provider)
          await keychain.set(liveAccounts[provider], key)
          revoke(provider)

          return true
        },
      })

      return { saved: saved && trusted() }
    } catch {
      return { saved: false }
    }
  }
}
