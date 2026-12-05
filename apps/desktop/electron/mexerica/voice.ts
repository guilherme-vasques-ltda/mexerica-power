import { BrowserWindow } from 'electron'

import {
  capabilitiesFromResponse,
  offerForOrigin,
  parseVoiceKey,
  isVoiceKeyOwnerRequest,
  parseVoiceKeys,
  readJsonUpTo,
  readUpTo,
  speechAudioType,
  VOICE_ANSWER_MAX_BYTES,
  VOICE_OFFLINE,
  VOICE_SPEECH_MAX_BYTES,
  VoiceAnswerTooLarge,
  unknownVoiceFailure,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { parseSpeechChoice, parseSpeechVoices } from '../../src/mexerica/voice/speech-voices.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { voiceTranscribe } from '../atlas/voice.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { INSECURE_SERVER, VOICE_ERRORS } from './voice-errors.ts'
import {
  dictationAccount,
  transcribeAsNuphos,
  transcribeOnServer,
  transcribeWithProvider,
} from './voice-transcription.ts'

import type { VoiceProvider } from '../../src/mexerica/voice/contract.ts'
import type { SpeechChoice } from '../../src/mexerica/voice/speech-voices.ts'
import type { IpcMainInvokeEvent } from 'electron'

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
  const text = res.ok
    ? await readUpTo(res, VOICE_ANSWER_MAX_BYTES)
        .then((bytes) => new TextDecoder().decode(bytes))
        .catch(() => '')
    : ''

  stillCurrent(account)

  return offerForOrigin(account.api, capabilitiesFromResponse(res.status, text))
}

const keyPath = (provider: VoiceProvider) => `/mexerica-voice/keys/${encodeURIComponent(provider)}`

const AUDIO_TOO_LARGE = 'The audio for this text was too large to play'

/** The error a refused voice request shows: only a known code, never the body. */
export function voiceErrorFor(status: number, answer: unknown) {
  const code = (answer as { error?: { code?: unknown } } | null)?.error?.code
  const known = typeof code === 'string' ? VOICE_ERRORS[code] : undefined

  return known
    ? buildAtlasError(known, code as string)
    : buildAtlasError('Could not reach the server; try again', unknownVoiceFailure(status))
}

/**
 * One call to the voice routes: the AI sharing notice this build shows, no redirect, no retry.
 * Only a known error code reaches the window, never the body. Seeing and removing one's own keys
 * sends no notice: they need no AI sharing consent.
 */
export async function voiceRequest(
  method: string,
  path: string,
  body?: unknown,
  expectStatus?: number,
): Promise<unknown> {
  const account = await signedIn()
  let res: Response

  if (body !== undefined && !voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  try {
    res = await fetch(`${account.api}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${account.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        ...(isVoiceKeyOwnerRequest(method, path)
          ? {}
          : { 'x-nuphos-ai-consent-version': AI_CONSENT_VERSION }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      cache: 'no-store',
      signal: accountSignal(account, 60_000),
    })
  } catch {
    stillCurrent(account)
    throw buildAtlasError('Could not reach the server; try again', VOICE_OFFLINE)
  }
  stillCurrent(account)
  const answer = await readJsonUpTo(res)

  // A proxy page answering 200 is not the server's answer: only the status it promises counts.
  if (res.ok && expectStatus !== undefined && res.status !== expectStatus)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  if (!res.ok) throw voiceErrorFor(res.status, answer)

  return answer
}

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
  const account = await signedIn()

  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  const timeout = accountSignal(account, 90_000)
  const res = await fetch(`${account.api}/mexerica-voice/speech`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${account.token}`,
      'content-type': 'application/json',
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    // A preview sends the choice it plays; a reply is read with the saved one.
    body: JSON.stringify(
      choice ? { provider, text, model: choice.model, voice: choice.voice } : { provider, text },
    ),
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
    audio: await readUpTo(res, VOICE_SPEECH_MAX_BYTES).catch((error: unknown) => {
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
  provider: VoiceProvider,
  text: string,
  choice?: SpeechChoice,
) {
  const stop = new AbortController()

  speaking.set(requestId, stop)
  try {
    return await speakWithProvider(provider, text, stop.signal, choice)
  } finally {
    speaking.delete(requestId)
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
  'mexerica:speak': (
    _e: unknown,
    requestId: string,
    provider: VoiceProvider,
    text: string,
    choice?: SpeechChoice,
  ) => speakFor(requestId, provider, text, choice),
  'mexerica:speechVoices': () => speechVoices.list(),
  'mexerica:saveSpeechVoice': (_e: unknown, provider: VoiceProvider, choice: SpeechChoice) =>
    speechVoices.save(provider, choice),
  'mexerica:transcribe': (
    _e: unknown,
    account: string,
    provider: VoiceProvider,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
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
