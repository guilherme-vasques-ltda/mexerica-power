import {
  parseVoiceCapabilities,
  parseVoiceKey,
  parseVoiceKeys,
  voiceUnavailable,
} from '../../src/mexerica/voice/contract.ts'
import { call } from '../atlas/client.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'

export async function readVoiceCapabilities() {
  try {
    return parseVoiceCapabilities(await call('GET', '/mexerica-voice/capabilities'))
  } catch (err) {
    if (voiceUnavailable(err)) return null
    throw err
  }
}

const keyPath = (provider: VoiceProvider) => `/mexerica-voice/keys/${encodeURIComponent(provider)}`

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const voiceKeys = {
  list: async () => parseVoiceKeys(await call('GET', '/mexerica-voice/keys')),
  save: async (provider: VoiceProvider, key: string) =>
    parseVoiceKey(await call('PUT', keyPath(provider), { key }, { retry: false })),
  test: async (provider: VoiceProvider) =>
    parseVoiceKey(await call('POST', `${keyPath(provider)}/test`, undefined, { retry: false })),
  remove: async (provider: VoiceProvider) => {
    await call('DELETE', keyPath(provider), undefined, { retry: false })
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
