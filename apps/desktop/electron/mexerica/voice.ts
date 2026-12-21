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
import { parseModelSelection } from '../../shared/mexerica/voice/model-catalog.ts'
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
import { readOffer, speakFor, stopSpeaking, voiceRequest } from './voice-request.ts'
import { requestSpeech, speakWithProvider } from './voice-speech.ts'
import {
  dictationAccount,
  transcribeAsNuphos,
  transcribeOnServer,
  transcribeWithProvider,
} from './voice-transcription.ts'

import type { SpeechChoice, VoiceProvider } from '../../shared/mexerica/voice/providers.ts'
import type {
  VoiceKeyProvider,
  VoiceModelProvider,
} from '../../shared/mexerica/voice/model-catalog.ts'
import type { IpcMainInvokeEvent } from 'electron'

export { voiceErrorFor, voiceRequest } from './voice-request.ts'

export async function readVoiceCapabilities(team?: unknown) {
  const teamId = areaText(team)
  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
  const { api, status, text } = await readOffer(`/mexerica-voice/capabilities${query}`)

  return offerForOrigin(api, capabilitiesFromResponse(status, text))
}

const keyPath = (provider: VoiceKeyProvider) =>
  `/mexerica-voice/keys/${encodeURIComponent(provider)}`

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const voiceKeys = {
  list: async () =>
    parseVoiceKeys(await voiceRequest('GET', '/mexerica-voice/keys?catalogVersion=1')),
  save: async (provider: VoiceKeyProvider, key: string) =>
    parseVoiceKey(
      provider === 'meta'
        ? await requestMuseKey('PUT', keyPath(provider), { key })
        : await voiceRequest('PUT', keyPath(provider), { key }),
    ),
  test: async (provider: VoiceKeyProvider) =>
    parseVoiceKey(
      provider === 'meta'
        ? await requestMuseKey('POST', `${keyPath(provider)}/test`)
        : await voiceRequest('POST', `${keyPath(provider)}/test`),
    ),
  remove: async (provider: VoiceKeyProvider) => {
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
  'mexerica:saveVoiceKey': (_e: unknown, provider: VoiceKeyProvider, key: string) =>
    voiceKeys.save(provider, key),
  'mexerica:testVoiceKey': (_e: unknown, provider: VoiceKeyProvider) => voiceKeys.test(provider),
  'mexerica:removeVoiceKey': (_e: unknown, provider: VoiceKeyProvider) =>
    voiceKeys.remove(provider),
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
    provider: VoiceModelProvider,
    text: string,
    choice?: SpeechChoice,
    reserve?: unknown,
    expectedAccount?: unknown,
    catalogVersion?: 1,
  ) => {
    if (catalogVersion === 1 && (typeof expectedAccount !== 'string' || !expectedAccount))
      throw new AccountChangedError()
    if (
      catalogVersion !== undefined &&
      (catalogVersion !== 1 || !parseModelSelection({ ...choice, provider }, 'tts'))
    )
      throw buildAtlasError('This model or voice is not offered', 'voice_choice_invalid')

    return speakFor(requestId, (stop) =>
      speakWithProvider(provider, text, stop, choice, reserve, expectedAccount, catalogVersion),
    )
  },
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
  'mexerica:readModelPreview': (
    _e: unknown,
    requestId: string,
    input: unknown,
    rawLanguage: unknown,
    expectedAccount: unknown,
  ) => {
    if (typeof expectedAccount !== 'string' || !expectedAccount) throw new AccountChangedError()
    const choice = parseModelSelection(input, 'tts')
    const language = areaText(rawLanguage, 35)

    if (!choice || !language)
      throw buildAtlasError('This model or voice is not offered', 'voice_choice_invalid')

    return speakFor(requestId, (stop) =>
      requestSpeech(
        '/mexerica-voice/speech/preview',
        { catalogVersion: 1, choice, language },
        stop,
        2 * 1024 * 1024,
        expectedAccount,
      ),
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
    provider: VoiceModelProvider,
    file: { filename: string; bytes: Uint8Array; contentType?: string; seconds?: number },
    prompt?: string,
    reserve?: unknown,
    requestId?: unknown,
    language?: unknown,
    model?: unknown,
  ) => {
    const id = areaText(requestId)

    return id
      ? speakFor(id, (stop) =>
          transcribeWithProvider(account, provider, file, prompt, reserve, stop, language, model),
        )
      : transcribeWithProvider(account, provider, file, prompt, reserve, undefined, language, model)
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
  'mexerica:stopSpeaking': (_e: unknown, requestId: string) => stopSpeaking(requestId),
  // One reading at a time across windows: the others stop theirs, pending audio included.
  'mexerica:readingStarted': (e: IpcMainInvokeEvent) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && window.webContents.id !== e.sender.id)
        window.webContents.send('mexerica:stopReading')
    }
  },
}
