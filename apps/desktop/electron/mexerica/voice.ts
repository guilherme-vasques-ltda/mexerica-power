import { BrowserWindow } from 'electron'

import { areaText, parseCloudRead } from '../../src/mexerica/voice/bot-voice-areas.ts'
import {
  capabilitiesFromResponse,
  MUSE_TERMS_VERSION,
  offerForOrigin,
  parseMuseTerms,
  parseVoiceKey,
  parseVoiceKeys,
  readJsonUpTo,
  readUpTo,
  speechAudioType,
  VOICE_SPEECH_MAX_BYTES,
  VoiceAnswerTooLarge,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { parseSpeechChoice, parseSpeechVoices } from '../../src/mexerica/voice/speech-voices.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { voiceTranscribe } from '../atlas/voice.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { audioToolsChannels } from './audio-tools.ts'
import { botVoiceChannels } from './bot-voice.ts'
import { transcriptionChannels } from './transcription.ts'
import { voiceCostChannels } from './voice-cost.ts'
import { INSECURE_SERVER, VOICE_ERRORS } from './voice-errors.ts'
import { readOffer, voiceRequest } from './voice-request.ts'

export { voiceErrorFor, voiceRequest } from './voice-request.ts'
import {
  dictationAccount,
  transcribeAsNuphos,
  transcribeOnServer,
  transcribeWithProvider,
} from './voice-transcription.ts'

import type { SpeechToText, VoiceProvider } from '../../src/mexerica/voice/contract.ts'
import type { SpeechChoice } from '../../src/mexerica/voice/speech-voices.ts'
import type { IpcMainInvokeEvent } from 'electron'

export async function readVoiceCapabilities(team?: unknown) {
  const teamId = areaText(team)
  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
  const { api, status, text } = await readOffer(`/mexerica-voice/capabilities${query}`)

  return offerForOrigin(api, capabilitiesFromResponse(status, text))
}

const keyPath = (provider: VoiceProvider) => `/mexerica-voice/keys/${encodeURIComponent(provider)}`

const AUDIO_TOO_LARGE = 'The audio for this text was too large to play'

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const voiceKeys = {
  list: async () => parseVoiceKeys(await voiceRequest('GET', '/mexerica-voice/keys')),
  save: async (provider: VoiceProvider, key: string) =>
    parseVoiceKey(await voiceRequest('PUT', keyPath(provider), { key })),
  test: async (provider: VoiceProvider) =>
    parseVoiceKey(await voiceRequest('POST', `${keyPath(provider)}/test`)),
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

/**
 * The audio of `text` in the provider's voice, made with the person's own key on the server and
 * handed straight back. Nothing is kept here either; the window plays it from memory.
 */
export async function speakWithProvider(
  provider: VoiceProvider,
  text: string,
  stop?: AbortSignal,
  choice?: SpeechChoice,
) {
  return requestSpeech(
    '/mexerica-voice/speech',
    choice ? { provider, text, model: choice.model, voice: choice.voice } : { provider, text },
    stop,
  )
}

async function requestSpeech(
  path: string,
  body: object,
  stop?: AbortSignal,
  max = VOICE_SPEECH_MAX_BYTES,
) {
  const account = await signedIn()

  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  const timeout = accountSignal(account, 90_000)
  const res = await fetch(`${account.api}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${account.token}`,
      'content-type': 'application/json',
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-mexerica-ai-consent-version': AI_CONSENT_VERSION,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    // The text of the conversation goes to this server only, never to where it redirects.
    redirect: 'error',
    signal: stop ? AbortSignal.any([timeout, stop]) : timeout,
  })

  stillCurrent(account)
  if (!res.ok) {
    const answer = (await readJsonUpTo(res)) as {
      error?: { code?: string }
    } | null
    const code = answer?.error?.code
    const known = code === undefined ? undefined : VOICE_ERRORS[code]

    throw known ? buildAtlasError(known, code) : new Error(`HTTP ${String(res.status)}`)
  }

  const type = speechAudioType(res.headers.get('content-type'))

  // Only audio is read with the audio limit; a page or JSON answering 200 is not the server's audio.
  if (!type) {
    await res.body?.cancel().catch(() => undefined)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  }

  return {
    type,
    audio: await readUpTo(res, max).catch((error: unknown) => {
      stillCurrent(account)
      throw error instanceof VoiceAnswerTooLarge
        ? buildAtlasError(AUDIO_TOO_LARGE, 'voice_audio_too_large')
        : error
    }),
  }
}

/** Readings still waiting for audio, so Stop reaches the request and the server stops asking the provider. */
const speaking = new Map<string, AbortController>()

async function speakFor(
  requestId: string,
  play: (stop: AbortSignal) => ReturnType<typeof requestSpeech>,
) {
  const stop = new AbortController()

  speaking.set(requestId, stop)
  try {
    return await play(stop.signal)
  } finally {
    if (speaking.get(requestId) === stop) speaking.delete(requestId)
  }
}

const MUSE_TERMS = '/mexerica-voice/dictation/muse-terms'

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
  'mexerica:speak': (
    _e: unknown,
    requestId: string,
    provider: VoiceProvider,
    text: string,
    choice?: SpeechChoice,
  ) => speakFor(requestId, (stop) => speakWithProvider(provider, text, stop, choice)),
  'mexerica:speakAsBot': (
    _e: unknown,
    requestId: string,
    team: unknown,
    bot: unknown,
    text: string,
  ) => {
    const teamId = areaText(team)
    const botId = areaText(bot)

    if (!teamId || !botId) throw buildAtlasError('Voice not available', 'not_found')

    return speakFor(requestId, (stop) =>
      requestSpeech(
        `/mexerica-voice/speech?teamId=${encodeURIComponent(teamId)}`,
        { botId, text },
        stop,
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
  'mexerica:museTerms': async () => parseMuseTerms(await voiceRequest('GET', MUSE_TERMS)),
  'mexerica:acceptMuseTerms': async (_e: unknown, version: unknown) => {
    if (version !== MUSE_TERMS_VERSION) {
      throw buildAtlasError('Update the app to use Muse', 'voice_muse_terms_changed')
    }

    return parseMuseTerms(await voiceRequest('PUT', MUSE_TERMS, { version }))
  },
  'mexerica:speechVoices': () => speechVoices.list(),
  'mexerica:saveSpeechVoice': (_e: unknown, provider: VoiceProvider, choice: SpeechChoice) =>
    speechVoices.save(provider, choice),
  'mexerica:transcribe': (
    _e: unknown,
    account: string,
    provider: SpeechToText,
    file: { filename: string; bytes: Uint8Array; contentType?: string; seconds?: number },
    prompt?: string,
  ) => transcribeWithProvider(account, provider, file, prompt),
  'mexerica:transcribeOnServer': (
    _e: unknown,
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ) => transcribeOnServer(account, teamId, file, prompt),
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
