import { RESERVE_HEADER, reserveRequest } from '../../shared/mexerica/voice/voice-reserve.ts'
import {
  readJsonUpTo,
  readUpTo,
  speechAudioType,
  VOICE_SPEECH_MAX_BYTES,
  VoiceAnswerTooLarge,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { AccountChangedError } from '../auth-session.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { accountOf } from '../main/account-leave-core.ts'

import { INSECURE_SERVER, VOICE_ERRORS } from './voice-errors.ts'

import type { SpeechChoice } from '../../shared/mexerica/voice/providers.ts'
import type { VoiceModelProvider } from '../../shared/mexerica/voice/model-catalog.ts'

const AUDIO_TOO_LARGE = 'The audio for this text was too large to play'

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
  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  const timeout = accountSignal(account, 90_000)

  stop?.throwIfAborted()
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
    await res.body?.cancel().catch(() => {})
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  }

  const audio = await readUpTo(res, max).catch((error: unknown) => {
    stillCurrent(account)
    stop?.throwIfAborted()
    throw error instanceof VoiceAnswerTooLarge
      ? buildAtlasError(AUDIO_TOO_LARGE, 'voice_audio_too_large')
      : error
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
