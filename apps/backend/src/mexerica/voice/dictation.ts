import { AppError } from '@/lib/errors'
import { DEEPGRAM_API, DEEPGRAM_LISTEN, deepgramText } from '@/mexerica/transcription/deepgram'

import { readAnswer, TRANSCRIPTION_TIMEOUT_MS, unreachable } from './transcription'

import type { Recording } from './transcription-upload'
import type { Upstream } from './keys'
import type { DictationHints } from './dictation-hints'

/**
 * The providers added to dictation on the person's own key: Deepgram (the key saved for
 * transcription), ElevenLabs Scribe and Meta's Muse Voice Transcribe (keys saved for voice).
 */
export const DICTATION_PROVIDERS = ['deepgram', 'elevenlabs', 'meta'] as const
export type DictationProvider = (typeof DICTATION_PROVIDERS)[number]

export const dictationProvider = (value: string): value is DictationProvider =>
  DICTATION_PROVIDERS.some((provider) => provider === value)

/** The version of the notice about Meta a person accepts before their first Muse dictation. */
export const MUSE_TERMS_VERSION = 2

export const dictationUnavailable = () =>
  new AppError(
    409,
    'voice_dictation_provider_unavailable',
    'This provider is not offered for dictation on this server',
  )

/** Muse takes at most ten minutes of audio per request. */
export const MUSE_MAX_SECONDS = 600

const ELEVENLABS_MODEL = 'scribe_v3'
const MUSE_MODEL = 'muse-voice-transcribe-1.0'

/** The model each provider dictates with, as the usage record names it. */
export const DICTATION_MODEL: Record<DictationProvider, string> = {
  deepgram: 'nova-3',
  elevenlabs: ELEVENLABS_MODEL,
  meta: MUSE_MODEL,
}

export const DICTATION_MODELS: Readonly<Record<DictationProvider, readonly string[]>> = {
  deepgram: [DICTATION_MODEL.deepgram, 'nova-2'],
  elevenlabs: [DICTATION_MODEL.elevenlabs, 'scribe_v2'],
  meta: [DICTATION_MODEL.meta],
}

/**
 * The length of a WAV recording in seconds, read from its header, or null when it is not a mono
 * 16-bit PCM WAV at 16 or 24 kHz, the only audio Muse reads.
 */
export function museWavSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 44) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || view.getUint32(4, true) !== bytes.byteLength - 8)
    return null
  let at = 12
  let format: { channels: number; rate: number; bits: number; pcm: boolean } | null = null
  let seconds: number | null = null

  while (at + 8 <= bytes.byteLength) {
    const id = tag(at)
    const size = view.getUint32(at + 4, true)
    const next = at + 8 + size + (size % 2)

    if (next > bytes.byteLength) return null
    if (id === 'fmt ') {
      if (format || size < 16) return null
      const rate = view.getUint32(at + 12, true)

      format = {
        pcm:
          view.getUint16(at + 8, true) === 1 &&
          view.getUint32(at + 16, true) === rate * 2 &&
          view.getUint16(at + 20, true) === 2,
        channels: view.getUint16(at + 10, true),
        rate,
        bits: view.getUint16(at + 22, true),
      }
    }
    if (id === 'data') {
      if (
        seconds !== null ||
        !format?.pcm ||
        format.channels !== 1 ||
        format.bits !== 16 ||
        !size ||
        size % 2
      )
        return null
      if (format.rate !== 16_000 && format.rate !== 24_000) return null

      seconds = size / (format.rate * 2)
    }
    at = next
  }

  return at === bytes.byteLength ? seconds : null
}

const file = (audio: Recording) => new Blob([audio.bytes], { type: audio.type })

/** Each provider's request for a finished recording; ids and endpoints from its public docs. */
export const DICTATION: Record<
  DictationProvider,
  (
    key: string,
    audio: Recording,
    hints?: DictationHints,
    model?: string,
  ) => {
    url: string
    init: RequestInit
  }
> = {
  // Nova-3 with the language found from the audio; opted out of model improvement, so Deepgram
  // keeps the audio only while it processes it.
  deepgram: (key, audio, _hints, model = DICTATION_MODEL.deepgram) => {
    const url = new URL(DEEPGRAM_LISTEN, DEEPGRAM_API)

    url.searchParams.set('model', model)

    return {
      url: url.href,
      init: {
        method: 'POST',
        headers: { Authorization: `Token ${key}`, 'Content-Type': audio.type },
        body: file(audio),
      },
    }
  },
  elevenlabs: (key, audio, _hints, model = ELEVENLABS_MODEL) => {
    const form = new FormData()

    form.append('model_id', model)
    form.append('file', file(audio), `dictation.${audio.extension}`)

    return {
      url: 'https://api.elevenlabs.io/v1/speech-to-text',
      init: { method: 'POST', headers: { 'xi-api-key': key }, body: form },
    }
  },
  meta: (key, audio, hints, model = MUSE_MODEL) => {
    const form = new FormData()

    form.append(
      'request',
      new Blob(
        [
          JSON.stringify({
            mode: 'PUSH_TO_TALK',
            model,
            audioEncoding: 'WAV',
            ...(hints?.language && { languageBias: ['Portuguese'] }),
            ...(hints?.vocabulary.length && { keywords: hints.vocabulary }),
          }),
        ],
        { type: 'application/json' },
      ),
    )
    form.append('audio', file(audio), 'dictation.wav')

    return {
      url: 'https://api.meta.ai/v1/asr/transcribe',
      init: {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        body: form,
      },
    }
  },
}

const LANGUAGE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/u

/** The answer's text and language, whatever shape each provider gives them. */
export function dictationTranscriptOf(
  provider: DictationProvider,
  answer: unknown,
): { text: string; language: string | null } | null {
  if (!answer || typeof answer !== 'object') return null
  if (provider === 'deepgram') {
    try {
      const { text, language } = deepgramText(answer)

      return { text: text.trim(), language }
    } catch {
      return null
    }
  }
  const reply = answer as { text?: unknown; transcript?: unknown; language_code?: unknown }
  const text = provider === 'meta' ? reply.transcript : reply.text

  if (typeof text !== 'string') return null
  const language = provider === 'elevenlabs' ? reply.language_code : undefined

  return {
    text: text.trim(),
    language: typeof language === 'string' && LANGUAGE.test(language) ? language : null,
  }
}

/** What a refusal means, from its status alone; the provider's own text is never read. */
function dictationRefusal(
  status: number,
  provider: DictationProvider,
  exactModel: boolean,
): AppError {
  if (status === 401 || (status === 403 && provider !== 'meta' && !exactModel)) {
    return new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
  }
  if (status === 403)
    return new AppError(
      409,
      'voice_provider_refused',
      'The provider refused voice to text for this key',
    )
  if (status === 402) {
    return new AppError(402, 'voice_provider_no_credit', 'The provider account has no credit left')
  }
  if (status === 429) {
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (status === 413) {
    return new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
  }
  if (status === 400 || status === 415 || status === 422) {
    return new AppError(415, 'voice_audio_invalid', 'The provider did not accept this recording')
  }

  return unreachable()
}

const timedOut = (error: unknown, signal: AbortSignal) =>
  (error as { name?: unknown } | null)?.name === 'TimeoutError' ||
  (signal.aborted && (signal.reason as { name?: unknown } | undefined)?.name === 'TimeoutError')

/**
 * Asks the provider for the text of a recording with the person's key. Nothing is kept here; a
 * refusal throws its own code and a provider that takes too long `voice_provider_timeout`.
 */
export async function dictate(
  provider: DictationProvider,
  key: string,
  audio: Recording,
  upstream: Upstream,
  signal?: AbortSignal,
  hints?: DictationHints,
  model?: string,
): Promise<{ text: string; language: string | null }> {
  if (model !== undefined && !DICTATION_MODELS[provider].includes(model))
    throw new AppError(422, 'voice_choice_invalid', 'This model or voice is not offered')
  if (provider === 'meta') {
    const seconds = museWavSeconds(audio.bytes)

    if (seconds === null) {
      throw new AppError(415, 'voice_audio_invalid', 'This recording format is not supported')
    }
    if (seconds > MUSE_MAX_SECONDS) {
      throw new AppError(
        413,
        'voice_recording_too_long',
        'The recording is too long for this provider',
      )
    }
  }
  const { url, init } = DICTATION[provider](key, audio, hints, model)
  const timeout = AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS)
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response

  deadline.throwIfAborted()
  try {
    response = await upstream(url, { ...init, redirect: 'error', signal: deadline })
  } catch (error) {
    signal?.throwIfAborted()
    if (timedOut(error, timeout)) {
      throw new AppError(504, 'voice_provider_timeout', 'The voice provider took too long')
    }
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw dictationRefusal(response.status, provider, model !== undefined)
  }
  const transcript = dictationTranscriptOf(provider, await readAnswer(response))

  signal?.throwIfAborted()
  if (!transcript) throw unreachable()

  return transcript
}
