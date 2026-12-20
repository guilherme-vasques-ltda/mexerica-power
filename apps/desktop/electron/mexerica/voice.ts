import { BrowserWindow } from 'electron'

import { areaText, parseCloudRead } from '../../shared/mexerica/voice/bot-voice-areas.ts'
import {
  isReserveArea,
  parseReserveChange,
  reserveRequest,
  reserveRevision,
} from '../../shared/mexerica/voice/voice-reserve.ts'
import {
  capabilitiesFromResponse,
  offerForOrigin,
  parseVoiceKey,
  parseVoiceKeys,
  VOICE_SPEECH_MAX_BYTES,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { parseSpeechChoice, parseSpeechVoices } from '../../src/mexerica/voice/speech-voices.ts'
import { signedIn } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { voiceTranscribe } from '../atlas/voice.ts'
import { AccountChangedError } from '../auth-session.ts'
import { accountOf } from '../main/account-leave-core.ts'

import { audioToolsChannels } from './audio-tools.ts'
import { botVoiceChannels } from './bot-voice.ts'
import {
  acceptMuseTerms,
  readMuseTerms,
  requestMuseKey,
  revokeMuseTerms,
} from './muse-dictation-consent.ts'
import { transcriptionChannels } from './transcription.ts'
import { voiceCostChannels } from './voice-cost.ts'
import { INSECURE_SERVER } from './voice-errors.ts'
import { readOffer, voiceRequest } from './voice-request.ts'
import { requestSpeech, speakWithProvider } from './voice-speech.ts'
import {
  dictationAccount,
  transcribeAsNuphos,
  transcribeOnServer,
  transcribeWithProvider,
} from './voice-transcription.ts'

import type { SpeechChoice, VoiceProvider } from '../../shared/mexerica/voice/providers.ts'
import type { SpeechToText } from '../../src/mexerica/voice/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

export { voiceErrorFor, voiceRequest } from './voice-request.ts'

export async function readVoiceCapabilities(team?: unknown) {
  const teamId = areaText(team)
  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
  const { api, status, text } = await readOffer(`/mexerica-voice/capabilities${query}`)

  return offerForOrigin(api, capabilitiesFromResponse(status, text))
}

const keyPath = (provider: VoiceProvider) => `/mexerica-voice/keys/${encodeURIComponent(provider)}`

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const voiceKeys = {
  list: async () => parseVoiceKeys(await voiceRequest('GET', '/mexerica-voice/keys')),
  save: async (provider: VoiceProvider, key: string) =>
    parseVoiceKey(
      provider === 'meta'
        ? await requestMuseKey('PUT', keyPath(provider), { key })
        : await voiceRequest('PUT', keyPath(provider), { key }),
    ),
  test: async (provider: VoiceProvider) =>
    parseVoiceKey(
      provider === 'meta'
        ? await requestMuseKey('POST', `${keyPath(provider)}/test`)
        : await voiceRequest('POST', `${keyPath(provider)}/test`),
    ),
  remove: async (provider: VoiceProvider) => {
    await voiceRequest('DELETE', keyPath(provider), undefined, 204)
  },
}

/** The models and voices each provider offers to read aloud, and the one the person picked. */
export const speechVoices = {
  list: async () =>
    parseSpeechVoices(await voiceRequest('GET', '/mexerica-voice/speech/voices', undefined, 200)),
  save: async (provider: VoiceProvider, choice: SpeechChoice) =>
    parseSpeechChoice(
      (
        (await voiceRequest(
          'PUT',
          `/mexerica-voice/speech/voices/${encodeURIComponent(provider)}`,
          { model: choice.model, voice: choice.voice },
          200,
        )) as { chosen?: unknown } | null
      )?.chosen,
    ),
}

/** Readings still waiting for audio, so Stop reaches the request and the server stops asking the provider. */
const speaking = new Map<string, AbortController>()

async function speakFor<T>(requestId: string, play: (stop: AbortSignal) => Promise<T>) {
  const stop = new AbortController()

  speaking.set(requestId, stop)
  try {
    return await play(stop.signal)
  } finally {
    if (speaking.get(requestId) === stop) speaking.delete(requestId)
  }
}

async function reserveAccount(expected: unknown) {
  const account = await signedIn()

  if (typeof expected !== 'string' || !expected || accountOf(account) !== expected)
    throw new AccountChangedError()
  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')

  return account
}

/** The calls the Desktop window makes for voice; registered with the app's other channels. */
export const voiceChannels = {
  'mexerica:voiceCapabilities': (_e: unknown, team?: unknown) => readVoiceCapabilities(team),
  'mexerica:voiceKeys': () => voiceKeys.list(),
  'mexerica:saveVoiceKey': (_e: unknown, provider: VoiceProvider, key: string) =>
    voiceKeys.save(provider, key),
  'mexerica:testVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.test(provider),
  'mexerica:removeVoiceKey': (_e: unknown, provider: VoiceProvider) => voiceKeys.remove(provider),
  ...transcriptionChannels,
  ...botVoiceChannels,
  ...audioToolsChannels,
  ...voiceCostChannels,
  'mexerica:voiceReserve': async (_e: unknown, area: unknown, expected: unknown) => {
    if (!isReserveArea(area)) throw buildAtlasError('Voice not available', 'voice_reserve_invalid')

    return voiceRequest('GET', `/mexerica-voice/reserve/${area}`, undefined, 200, {
      account: await reserveAccount(expected),
    })
  },
  'mexerica:saveVoiceReserve': async (
    _e: unknown,
    area: unknown,
    raw: unknown,
    revision: unknown,
    expected: unknown,
  ) => {
    const ifRevision = reserveRevision(revision)

    if (!isReserveArea(area) || !ifRevision)
      throw buildAtlasError('Voice not available', 'voice_reserve_invalid')
    const value = parseReserveChange(area, raw)

    if (value === undefined) throw buildAtlasError('Voice not available', 'voice_reserve_invalid')

    return voiceRequest('PATCH', `/mexerica-voice/reserve/${area}`, { value, ifRevision }, 200, {
      account: await reserveAccount(expected),
    })
  },
  'mexerica:speak': (
    _e: unknown,
    requestId: string,
    provider: VoiceProvider,
    text: string,
    choice?: SpeechChoice,
    reserve?: unknown,
    expectedAccount?: unknown,
  ) =>
    speakFor(requestId, (stop) =>
      speakWithProvider(provider, text, stop, choice, reserve, expectedAccount),
    ),
  'mexerica:speakAsBot': (
    _e: unknown,
    requestId: string,
    team: unknown,
    bot: unknown,
    text: string,
    revision: unknown,
    reserve?: unknown,
    expectedAccount?: unknown,
  ) => {
    const teamId = areaText(team)
    const botId = areaText(bot)
    const ifRevision = areaText(revision, 128)

    if (!teamId || !botId || !ifRevision) throw buildAtlasError('Voice not available', 'not_found')

    return speakFor(requestId, (stop) =>
      requestSpeech(
        `/mexerica-voice/speech?teamId=${encodeURIComponent(teamId)}`,
        { botId, text, ifRevision, ...reserveRequest(reserve) },
        stop,
        VOICE_SPEECH_MAX_BYTES,
        expectedAccount,
      ),
    )
  },
  'mexerica:readVoicePreview': (
    _e: unknown,
    requestId: string,
    input: unknown,
    rawLanguage: unknown,
  ) => {
    const choice = parseCloudRead(input)
    const language = areaText(rawLanguage, 35)

    if (!choice || !language)
      throw buildAtlasError('This model or voice is not offered', 'voice_choice_invalid')

    return speakFor(requestId, (stop) =>
      requestSpeech('/mexerica-voice/speech/preview', { choice, language }, stop, 2 * 1024 * 1024),
    )
  },
  'mexerica:museTerms': () => readMuseTerms(),
  'mexerica:acceptMuseTerms': (_e: unknown, version: unknown) => acceptMuseTerms(version),
  'mexerica:revokeMuseTerms': () => revokeMuseTerms(),
  'mexerica:speechVoices': () => speechVoices.list(),
  'mexerica:saveSpeechVoice': (_e: unknown, provider: VoiceProvider, choice: SpeechChoice) =>
    speechVoices.save(provider, choice),
  'mexerica:transcribe': (
    _e: unknown,
    account: string,
    provider: SpeechToText,
    file: { filename: string; bytes: Uint8Array; contentType?: string; seconds?: number },
    prompt?: string,
    reserve?: unknown,
    requestId?: unknown,
    language?: unknown,
  ) => {
    const id = areaText(requestId)

    return id
      ? speakFor(id, (stop) =>
          transcribeWithProvider(account, provider, file, prompt, reserve, stop, language),
        )
      : transcribeWithProvider(account, provider, file, prompt, reserve, undefined, language)
  },
  'mexerica:transcribeOnServer': (
    _e: unknown,
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
    requestId?: unknown,
  ) => {
    const id = areaText(requestId)

    return id
      ? speakFor(id, (stop) => transcribeOnServer(account, teamId, file, prompt, stop))
      : transcribeOnServer(account, teamId, file, prompt)
  },
  'mexerica:transcribeAsNuphos': (
    _e: unknown,
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ) => transcribeAsNuphos(account, () => voiceTranscribe(teamId, file, prompt)),
  'mexerica:dictationAccount': () => dictationAccount(),
  'mexerica:stopSpeaking': (_e: unknown, requestId: string) => {
    speaking.get(requestId)?.abort()
  },
  // One reading at a time across windows: the others stop theirs, pending audio included.
  'mexerica:readingStarted': (e: IpcMainInvokeEvent) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && window.webContents.id !== e.sender.id)
        window.webContents.send('mexerica:stopReading')
    }
  },
}
