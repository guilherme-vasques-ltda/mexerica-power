import { parseSavedKey, parseSavedKeys } from '../../src/mexerica/voice/saved-keys.ts'
import {
  parseTranscriptionUsage,
  TRANSCRIPTION_PATH,
  TRANSCRIPTION_PROVIDERS,
  transcriptionFromResponse,
} from '../../src/mexerica/voice/transcription.ts'

import { readOffer, voiceRequest } from './voice-request.ts'

const keyPath = `${TRANSCRIPTION_PATH}/keys/${TRANSCRIPTION_PROVIDERS[0]}`
const savedKey = (answer: unknown) => parseSavedKey(answer, TRANSCRIPTION_PROVIDERS)

/** The person's own transcription key, kept in the same vault and the same way as a voice key. */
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
  'mexerica:saveTranscriptionKey': async (_e: unknown, key: string) =>
    savedKey(await voiceRequest('PUT', keyPath, { key }, 200)),
  'mexerica:testTranscriptionKey': async () =>
    savedKey(await voiceRequest('POST', `${keyPath}/test`, undefined, 200)),
  'mexerica:removeTranscriptionKey': async () => {
    await voiceRequest('DELETE', keyPath, undefined, 204)
  },
  'mexerica:transcriptionUsage': async () =>
    parseTranscriptionUsage(
      await voiceRequest('GET', `${TRANSCRIPTION_PATH}/usage`, undefined, 200),
    ),
}
