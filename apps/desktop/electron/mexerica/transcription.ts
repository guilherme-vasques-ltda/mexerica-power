import { parseSavedKey, parseSavedKeys } from '../../src/mexerica/voice/saved-keys.ts'
import {
  parseTranscriptionPreference,
  parseTranscriptionUsage,
  TRANSCRIPTION_PATH,
  TRANSCRIPTION_PROVIDERS,
  transcriptionFromResponse,
  transcriptionPreferenceChange,
  transcriptionProviderOf,
} from '../../src/mexerica/voice/transcription.ts'

import { readOffer, voiceRequest } from './voice-request.ts'

const keyPath = (provider: unknown) =>
  `${TRANSCRIPTION_PATH}/keys/${transcriptionProviderOf(provider)}`
const savedKey = (answer: unknown) => parseSavedKey(answer, TRANSCRIPTION_PROVIDERS)
const choicePath = `${TRANSCRIPTION_PATH}/preferences`

/** The person's own transcription keys, one per provider, kept in the same vault as voice keys. */
export const transcriptionChannels = {
  'mexerica:transcriptionCapabilities': async () => {
    const { api, status, text } = await readOffer(`${TRANSCRIPTION_PATH}/capabilities`)

    return transcriptionFromResponse(status, text, api)
  },
  'mexerica:transcriptionKeys': async () =>
    parseSavedKeys(
      await voiceRequest('GET', `${TRANSCRIPTION_PATH}/keys`, undefined, 200),
      TRANSCRIPTION_PROVIDERS,
    ),
  'mexerica:saveTranscriptionKey': async (_e: unknown, key: string, provider?: unknown) =>
    savedKey(await voiceRequest('PUT', keyPath(provider), { key }, 200)),
  'mexerica:testTranscriptionKey': async (_e: unknown, provider?: unknown) =>
    savedKey(await voiceRequest('POST', `${keyPath(provider)}/test`, undefined, 200)),
  'mexerica:removeTranscriptionKey': async (_e: unknown, provider?: unknown) => {
    await voiceRequest('DELETE', keyPath(provider), undefined, 204)
  },
  'mexerica:transcriptionUsage': async () =>
    parseTranscriptionUsage(
      await voiceRequest('GET', `${TRANSCRIPTION_PATH}/usage`, undefined, 200),
    ),
  'mexerica:transcriptionPreference': async () =>
    parseTranscriptionPreference(await voiceRequest('GET', choicePath, undefined, 200)),
  'mexerica:saveTranscriptionPreference': async (_e: unknown, change: unknown) => {
    const body = transcriptionPreferenceChange(change)

    if (!body) throw new Error('Invalid transcription choice')

    return parseTranscriptionPreference(await voiceRequest('PUT', choicePath, body, 200))
  },
}
