import {
  capabilitiesFromResponse,
  parseVoiceKey,
  parseVoiceKeys,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { buildAtlasError } from '../atlas/error.ts'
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

/**
 * The audio of `text` in the provider's voice, made with the person's own key on the server and
 * handed straight back. Nothing is kept here either; the window plays it from memory.
 */
export async function speakWithProvider(provider: VoiceProvider, text: string) {
  const account = await signedIn()
  const res = await fetch(`${account.api}/mexerica-voice/speech`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${account.token}`,
      'content-type': 'application/json',
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    body: JSON.stringify({ provider, text }),
    // The text of the conversation goes to this server only, never to where it redirects.
    redirect: 'error',
    signal: accountSignal(account, 90_000),
  })

  stillCurrent(account)
  if (!res.ok) {
    const answer = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string }
    } | null

    throw buildAtlasError(
      answer?.error?.message ?? `HTTP ${String(res.status)}`,
      answer?.error?.code,
    )
  }

  return {
    type: res.headers.get('content-type') ?? 'audio/mpeg',
    audio: new Uint8Array(await res.arrayBuffer()),
  }
}

/** The calls the Desktop window makes for voice; registered with the app's other channels. */
export const voiceChannels = {
  'mexerica:voiceCapabilities': () => readVoiceCapabilities(),
  'mexerica:voiceKeys': () => voiceKeys.list(),
  'mexerica:saveVoiceKey': (_e: unknown, provider: VoiceProvider, key: string) =>
    voiceKeys.save(provider, key),
  'mexerica:testVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.test(provider),
  'mexerica:removeVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.remove(provider),
  'mexerica:speak': (_e: unknown, provider: VoiceProvider, text: string) =>
    speakWithProvider(provider, text),
}
