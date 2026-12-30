import { RESERVE_HEADER, reserveRequest } from '../../shared/mexerica/voice/voice-reserve.ts'
import {
  readJsonUpTo,
  readUpTo,
  speechAudioType,
  VOICE_SPEECH_MAX_BYTES,
  VoiceAnswerTooLarge,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AccountChangedError } from '../auth-session.ts'
import { accountOf } from '../main/account-leave-core.ts'

import { VOICE_AUDIO_TOO_LARGE, VOICE_ERRORS } from './voice-errors.ts'
import { requireSafeVoice, voiceHeaders } from './voice-request.ts'

import type { VoiceModelProvider } from '../../shared/mexerica/voice/model-catalog.ts'
import type { SpeechChoice } from '../../shared/mexerica/voice/providers.ts'

/**
 * The audio of `text` in the provider's voice, made with the person's own key on the server and
 * handed straight back. Nothing is kept here either; the window plays it from memory.
 */
export async function speakWithProvider(
  provider: VoiceModelProvider,
  text: string,
  stop?: AbortSignal,
  choice?: SpeechChoice,
  reserve?: unknown,
  expectedAccount?: unknown,
  catalogVersion?: 1,
) {
  return requestSpeech(
    '/mexerica-voice/speech',
    {
      provider,
      text,
      ...(choice && { model: choice.model, voice: choice.voice }),
      ...(catalogVersion && { catalogVersion }),
      ...reserveRequest(reserve),
    },
    stop,
    VOICE_SPEECH_MAX_BYTES,
    expectedAccount,
  )
}

export async function requestSpeech(
  path: string,
  body: Record<string, unknown> & { reserveVersion?: 1 },
  stop?: AbortSignal,
  max = VOICE_SPEECH_MAX_BYTES,
  expectedAccount?: unknown,
) {
  const account = await signedIn()

  if (
    expectedAccount !== undefined &&
    (typeof expectedAccount !== 'string' || accountOf(account) !== expectedAccount)
  )
    throw new AccountChangedError()
  requireSafeVoice(account)
  const timeout = accountSignal(account, 90_000)

  stop?.throwIfAborted()
  const res = await fetch(`${account.api}${path}`, {
    method: 'POST',
    headers: {
      ...voiceHeaders(account),
      'content-type': 'application/json',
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
    const known =
      typeof code === 'string' && Object.hasOwn(VOICE_ERRORS, code) ? VOICE_ERRORS[code] : undefined

    stillCurrent(account)
    stop?.throwIfAborted()
    throw known ? buildAtlasError(known, code) : new Error(`HTTP ${String(res.status)}`)
  }

  const type = speechAudioType(res.headers.get('content-type'))

  // Only audio is read with the audio limit; a page or JSON answering 200 is not the server's audio.
  if (!type) {
    await res.body?.cancel().catch(() => {})
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  }

  const audio = await readUpTo(res, max).catch((error: unknown) => {
    stillCurrent(account)
    stop?.throwIfAborted()
    if (error instanceof VoiceAnswerTooLarge)
      throw buildAtlasError(VOICE_AUDIO_TOO_LARGE, 'voice_audio_too_large')
    // After the audio headers, an interrupted body carries no server error code.
    if (path !== '/mexerica-voice/speech/preview')
      throw buildAtlasError('The audio was interrupted', 'voice_audio_interrupted')
    throw error
  })

  stillCurrent(account)
  stop?.throwIfAborted()

  return {
    type,
    ...(body.reserveVersion === 1 &&
      res.headers.get(RESERVE_HEADER) === 'used' && { reserveUsed: true as const }),
    audio,
  }
}
