import {
  capabilitiesFromResponse,
  parseVoiceKey,
  parseVoiceKeys,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'

/** Read by status, not by body, so a server without voice behind any proxy leaves it hidden. */
export async function readVoiceCapabilities() {
  const account = await signedIn()
  const res = await fetch(`${account.api}/mexerica-voice/capabilities`, {
    headers: {
      authorization: `Bearer ${account.token}`,
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    cache: 'no-store',
    signal: accountSignal(account, 15_000),
  })

  if (res.status === 403 || res.status === 404) {
    await res.body?.cancel().catch(() => undefined)
    stillCurrent(account)

    return null
  }
  const text = res.ok ? await res.text() : ''

  stillCurrent(account)

  return capabilitiesFromResponse(res.status, text)
}

const keyPath = (provider: VoiceProvider) => `/mexerica-voice/keys/${encodeURIComponent(provider)}`

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const voiceKeys = {
  list: async () => parseVoiceKeys(await call('GET', '/mexerica-voice/keys')),
  save: async (provider: VoiceProvider, key: string) =>
    parseVoiceKey(
      await call('PUT', keyPath(provider), { key }, { retry: false, noRedirect: true }),
    ),
  test: async (provider: VoiceProvider) =>
    parseVoiceKey(
      await call('POST', `${keyPath(provider)}/test`, undefined, {
        retry: false,
        noRedirect: true,
      }),
    ),
  remove: async (provider: VoiceProvider) => {
    await call('DELETE', keyPath(provider), undefined, { retry: false, noRedirect: true })
  },
}

/** The calls the Desktop window makes for voice; registered with the app's other channels. */
export const voiceChannels = {
  'mexerica:voiceCapabilities': () => readVoiceCapabilities(),
  'mexerica:voiceKeys': () => voiceKeys.list(),
  'mexerica:saveVoiceKey': (_e: unknown, provider: VoiceProvider, key: string) =>
    voiceKeys.save(provider, key),
  'mexerica:testVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.test(provider),
  'mexerica:removeVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.remove(provider),
}
