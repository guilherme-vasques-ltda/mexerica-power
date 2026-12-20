import { AppError } from '@/lib/errors'

import { defaultSpeechChoice } from './speech-voices'
import { deliveryText, elevenVoiceSettings, googleSpeechInput } from './voice-tuning'

import type { VoiceProvider } from './capabilities'
import type { Upstream } from './keys'
import type { SpeechChoice } from './speech-voices'

/** How long the provider gets to make the audio: the apps wait 90 s for the answer. */
export const SPEECH_TIMEOUT_MS = 85_000

/** The longest text one read-aloud request may carry; a longer reply is read in parts. */
export const SPEECH_MAX_CHARS = 4000

/**
 * The most audio one read-aloud answer may carry: 32 MiB, about 11 minutes of 24 kHz WAV, almost
 * twice what the longest text takes when read slowly. The server stops reading the provider above it,
 * and the apps refuse an answer above it.
 */
export const SPEECH_MAX_AUDIO_BYTES = 32 * 1024 * 1024

/** Use the chosen model and voice, including the person's own ElevenLabs voices. */
export const SPEECH: Record<
  Exclude<VoiceProvider, 'meta'>,
  {
    request: (key: string, text: string, choice: SpeechChoice) => { url: string; init: RequestInit }
  }
> = {
  openai: {
    request: (key, text, choice) => ({
      url: 'https://api.openai.com/v1/audio/speech',
      init: {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: choice.model,
          voice: choice.voice,
          input: text,
          response_format: 'mp3',
          ...(choice.tuning?.speed === undefined ? {} : { speed: choice.tuning.speed }),
          ...(deliveryText(choice.tuning) ? { instructions: deliveryText(choice.tuning) } : {}),
        }),
      },
    }),
  },
  google: {
    request: (key, text, choice) => ({
      url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
      init: {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: choice.model,
          store: false,
          input: googleSpeechInput(text, choice.tuning),
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice: choice.voice }] },
        }),
      },
    }),
  },
  xai: {
    request: (key, text, choice) => ({
      url: 'https://api.x.ai/v1/tts',
      init: {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voice_id: choice.voice,
          language: 'auto',
          text_normalization: true,
          output_format: { codec: 'mp3' },
          ...(choice.tuning?.speed === undefined ? {} : { speed: choice.tuning.speed }),
        }),
      },
    }),
  },
  elevenlabs: {
    request: (key, text, choice) => ({
      url: `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(choice.voice)}?output_format=mp3_44100_128`,
      init: {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          model_id: choice.model,
          ...elevenVoiceSettings(choice.tuning),
        }),
      },
    }),
  },
}

export function speechText(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''

  if (!text || text.length > SPEECH_MAX_CHARS) {
    throw new AppError(
      422,
      'voice_text_invalid',
      `Text must be 1 to ${SPEECH_MAX_CHARS} characters`,
    )
  }

  return text
}

/** A 16-bit mono PCM buffer with the WAV header players need. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24_000): Uint8Array<ArrayBuffer> {
  const header = new DataView(new ArrayBuffer(44))
  const ascii = (offset: number, text: string) =>
    Array.from(text).forEach((char, i) => header.setUint8(offset + i, char.charCodeAt(0)))

  ascii(0, 'RIFF')
  header.setUint32(4, 36 + pcm.length, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  ascii(36, 'data')
  header.setUint32(40, pcm.length, true)
  const wav = new Uint8Array(44 + pcm.length)

  wav.set(new Uint8Array(header.buffer), 0)
  wav.set(pcm, 44)

  return wav
}

const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')

const tooLarge = () =>
  new AppError(502, 'voice_audio_too_large', 'The audio for this text was too large')

/** What a provider's refusal means, in our own codes; the provider's own text is never read. */
export function providerRefusal(status: number, provider: VoiceProvider): AppError {
  if (status === 403 && provider === 'xai')
    return new AppError(422, 'voice_voice_unavailable', 'This voice is not available')
  if (status === 401 || status === 403)
    return new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
  if (status === 402)
    return new AppError(402, 'voice_provider_no_credit', 'The provider account has no credit left')
  if (status === 429)
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  if (status === 404 && provider === 'elevenlabs')
    return new AppError(422, 'voice_voice_unavailable', 'This voice is not in the account')

  return new AppError(
    502,
    'voice_provider_unreachable',
    'Could not reach the voice provider',
    undefined,
    { cause: { providerStatus: status } },
  )
}

/** A body that declares more than the limit is refused before any of it is read. */
export const declaredOver = (response: Response, max: number) => {
  const length = Number(response.headers.get('content-length') ?? '')

  return Number.isFinite(length) && length > max
}

/** Reads a whole body, stopping and cancelling the provider's answer once it passes `max`. */
export async function readCapped(
  body: ReadableStream<Uint8Array>,
  max: number,
): Promise<Uint8Array> {
  const reader = body.getReader()
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw unreachable()
    })

    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      throw tooLarge()
    }
    parts.push(value)
  }

  return Buffer.concat(parts)
}

/** Passes the provider's audio on as it arrives, and breaks it off once it passes `max`. */
function capped(body: ReadableStream<Uint8Array>, max: number) {
  let size = 0

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size > max) controller.error(tooLarge())
        else controller.enqueue(Uint8Array.from(chunk))
      },
    }),
  )
}

type GoogleSpeechUsage = { total_input_tokens?: unknown; total_output_tokens?: unknown }

const positiveTokenCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0

function measuredSpeech(usage: GoogleSpeechUsage | undefined) {
  const inputTokens = usage?.total_input_tokens
  const outputTokens = usage?.total_output_tokens

  return positiveTokenCount(inputTokens) && positiveTokenCount(outputTokens)
    ? { usage: { inputTokens, outputTokens } }
    : {}
}

/**
 * Asks the provider for the audio of `text` with the person's key and hands it straight back.
 * Nothing is kept; the provider's own error text is never read or passed on.
 */
export async function synthesize(
  provider: VoiceProvider,
  key: string,
  text: string,
  upstream: Upstream,
  signal?: AbortSignal,
  maxBytes = SPEECH_MAX_AUDIO_BYTES,
  choice = defaultSpeechChoice(provider),
): Promise<{
  body: ReadableStream<Uint8Array<ArrayBuffer>> | Uint8Array<ArrayBuffer>
  type: string
  usage?: { inputTokens: number; outputTokens: number }
}> {
  if (provider === 'meta') throw new AppError(404, 'not_found', 'Unknown voice provider')
  const { url, init } = SPEECH[provider].request(key, text, choice)
  const timeout = AbortSignal.timeout(SPEECH_TIMEOUT_MS)
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response

  signal?.throwIfAborted()
  try {
    response = await upstream(url, {
      ...init,
      redirect: 'error',
      // As long as the apps wait, so audio still on its way is never thrown away.
      signal: deadline,
    })
  } catch {
    signal?.throwIfAborted()
    throw unreachable()
  }
  if (signal?.aborted) {
    await response.body?.cancel().catch(() => undefined)
    signal.throwIfAborted()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw providerRefusal(response.status, provider)
  }
  // Google sends the audio as Base64 inside JSON: a third more, plus room for the rest of the JSON.
  const maxBody = provider === 'google' ? Math.ceil((maxBytes * 4) / 3) + 64 * 1024 : maxBytes

  if (!response.body) throw unreachable()
  if (declaredOver(response, maxBody)) {
    await response.body.cancel().catch(() => undefined)
    throw tooLarge()
  }
  if (provider !== 'google') return { body: capped(response.body, maxBytes), type: 'audio/mpeg' }
  const raw = await readCapped(response.body, maxBody)
  signal?.throwIfAborted()
  const json = (() => {
    try {
      return JSON.parse(Buffer.from(raw).toString('utf8')) as unknown
    } catch {
      return null
    }
  })() as {
    steps?: { content?: { data?: string; mime_type?: string; mimeType?: string }[] }[]
    usage?: GoogleSpeechUsage
  } | null
  const audio = json?.steps
    ?.flatMap((step) => step.content ?? [])
    .findLast((part) => typeof part.data === 'string' && part.data.length > 0)

  if (!audio?.data) throw unreachable()
  const bytes = Uint8Array.from(Buffer.from(audio.data, 'base64'))

  const wav = Buffer.from(bytes.subarray(0, 4)).toString('latin1') === 'RIFF'

  // Bare PCM gains the 44-byte WAV header, so it must leave room for it.
  if (bytes.byteLength + (wav ? 0 : 44) > maxBytes) throw tooLarge()
  const measuredUsage = measuredSpeech(json?.usage)

  if (wav) return { body: bytes, type: 'audio/wav', ...measuredUsage }
  const mime = (audio.mime_type ?? audio.mimeType ?? '').toLowerCase()
  const rate = Number(/rate=(\d+)/u.exec(mime)?.[1] ?? 24_000)

  return { body: pcmToWav(bytes, rate), type: 'audio/wav', ...measuredUsage }
}
