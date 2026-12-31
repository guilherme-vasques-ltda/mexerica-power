import { AppError } from '@/lib/errors'

import type { Upstream } from '../keys'
import type { Recording } from '../transcription-upload'

const MAX_AUDIO_BYTES = 32 * 1024 * 1024
const MAX_TRANSCRIPT_BYTES = 1024 * 1024
const MAX_EVENT_CHARS = 1024 * 1024
const MAX_BASE64_BODY_BYTES = Math.ceil(MAX_AUDIO_BYTES / 3) * 4 + 64 * 1024
const AUDIO_TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav' } as const

type AudioFormat = keyof typeof AUDIO_TYPES

const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')
const tooLarge = () =>
  new AppError(502, 'voice_audio_too_large', 'The audio for this text was too large')
const timeout = () =>
  new AppError(504, 'voice_provider_timeout', 'The voice provider took too long')

function checkSignal(signal: AbortSignal) {
  if (signal.aborted && (signal.reason as { name?: unknown } | null)?.name === 'TimeoutError')
    throw timeout()
  signal.throwIfAborted()
}

export const bearer = (key: string) => ({ Authorization: `Bearer ${key}` })

export const jsonPost = (headers: Record<string, string>, body: object): RequestInit => ({
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const discard = (response: Response) => {
  void response.body?.cancel().catch(() => null)
}

async function send(upstream: Upstream, url: string, init: RequestInit, signal: AbortSignal) {
  checkSignal(signal)
  let response: Response

  try {
    response = await upstream(url, { ...init, redirect: 'error', signal })
  } catch (error) {
    checkSignal(signal)
    if ((error as { name?: unknown } | null)?.name === 'TimeoutError') throw timeout()
    throw unreachable()
  }
  if (signal.aborted) {
    discard(response)
    checkSignal(signal)
  }

  return response
}

export function refusal(status: number, kind?: 'speech' | 'transcription') {
  if (status === 401) return new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
  if (status === 403)
    return new AppError(409, 'voice_provider_refused', 'The provider refused voice for this key')
  if (status === 402)
    return new AppError(402, 'voice_provider_no_credit', 'The provider account has no credit left')
  if (status === 429)
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  if (kind === 'transcription') {
    if (status === 413)
      return new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
    if (status === 400 || status === 415 || status === 422)
      return new AppError(415, 'voice_audio_invalid', 'The provider did not accept this recording')
  }

  return unreachable()
}

export async function checkKey(upstream: Upstream, url: string, headers: Record<string, string>) {
  const response = await send(upstream, url, { headers }, AbortSignal.timeout(10_000))

  discard(response)
  if (response.ok) return 'ok'
  if (response.status === 401) return 'invalid'
  throw refusal(response.status)
}

export async function ask(
  upstream: Upstream,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  kind: 'speech' | 'transcription',
) {
  const response = await send(upstream, url, init, signal)

  if (!response.ok) {
    discard(response)
    throw refusal(response.status, kind)
  }

  return response
}

function boundedBody(
  response: Response,
  max: number,
  overflow: () => AppError,
  signal: AbortSignal,
) {
  if (!response.body) throw unreachable()
  if (Number(response.headers.get('content-length')) > max) {
    discard(response)
    throw overflow()
  }
  let size = 0

  return response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size > max) throw overflow()
        controller.enqueue(chunk)
      },
      flush() {
        if (!size) throw unreachable()
      },
    }),
    { signal },
  )
}

async function answer(response: Response, signal: AbortSignal, speech = false) {
  const body = boundedBody(
    response,
    speech ? MAX_BASE64_BODY_BYTES : MAX_TRANSCRIPT_BYTES,
    speech ? tooLarge : unreachable,
    signal,
  )

  try {
    const value: unknown = await new Response(body).json()

    if (!value || typeof value !== 'object' || Array.isArray(value)) throw unreachable()

    return value as Record<string, unknown>
  } catch (error) {
    checkSignal(signal)
    if (error instanceof AppError && error.code === 'voice_audio_too_large') throw tooLarge()
    throw unreachable()
  }
}

export function binarySpeech(response: Response, format: AudioFormat, signal: AbortSignal) {
  const type = AUDIO_TYPES[format]
  const upstreamType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  if (
    upstreamType !== type &&
    !(format === 'wav' && upstreamType === 'audio/x-wav') &&
    upstreamType !== 'application/octet-stream'
  ) {
    discard(response)
    throw unreachable()
  }

  return { body: boundedBody(response, MAX_AUDIO_BYTES, tooLarge, signal), type }
}

/**
 * Audio sent as Base64 pieces inside server-sent events. The link to the finished file that comes
 * with the last event is never followed.
 */
export function eventSpeech(response: Response, format: AudioFormat, signal: AbortSignal) {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  if (type !== 'text/event-stream') {
    discard(response)
    throw unreachable()
  }
  const decoder = new TextDecoder()
  let pending = ''
  let size = 0
  const read = (line: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.startsWith('data:')) return
    let event: { code?: unknown; output?: { audio?: { data?: unknown } } } | null

    try {
      event = JSON.parse(line.slice(5)) as typeof event
    } catch {
      throw unreachable()
    }
    if (event?.code) throw unreachable()
    const data = event?.output?.audio?.data

    if (typeof data !== 'string' || !data) return
    const bytes = new Uint8Array(Buffer.from(data, 'base64'))

    size += bytes.byteLength
    if (size > MAX_AUDIO_BYTES) throw tooLarge()
    controller.enqueue(bytes)
  }
  const body = boundedBody(response, MAX_BASE64_BODY_BYTES * 2, tooLarge, signal).pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n')

        pending = lines.pop() ?? ''
        if (pending.length > MAX_EVENT_CHARS) throw tooLarge()
        for (const line of lines) read(line, controller)
      },
      flush(controller) {
        read(pending, controller)
        if (!size) throw unreachable()
      },
    }),
    { signal },
  )

  return { body, type: AUDIO_TYPES[format] }
}

export async function base64Speech(response: Response, format: AudioFormat, signal: AbortSignal) {
  const { audio } = await answer(response, signal, true)

  if (
    typeof audio !== 'string' ||
    !audio.length ||
    audio.length % 4 !== 0 ||
    /[^A-Za-z0-9+/]/u.test(audio.replace(/={1,2}$/u, ''))
  ) {
    throw unreachable()
  }
  const bytes = Buffer.from(audio, 'base64')

  if (bytes.byteLength > MAX_AUDIO_BYTES) throw tooLarge()
  if (
    format === 'wav' &&
    (bytes.subarray(0, 4).toString('latin1') !== 'RIFF' ||
      bytes.subarray(8, 12).toString('latin1') !== 'WAVE')
  ) {
    throw unreachable()
  }

  return {
    body: new Blob([new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)]).stream(),
    type: AUDIO_TYPES[format],
  }
}

export async function transcript(response: Response, signal: AbortSignal) {
  const { text, language, usage } = await answer(response, signal)
  const seconds = (usage as { duration?: unknown } | null | undefined)?.duration

  if (typeof text !== 'string') throw unreachable()

  return {
    text: text.trim(),
    ...(typeof language === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/iu.test(language)
      ? { language }
      : {}),
    ...(Number.isSafeInteger(seconds) && (seconds as number) > 0
      ? { seconds: seconds as number }
      : {}),
  }
}

export function assertRecording(audio: Recording, formats: readonly string[], maxBytes: number) {
  if (!audio.bytes.byteLength || !formats.includes(audio.extension))
    throw new AppError(415, 'voice_audio_invalid', 'This recording format is not supported')
  if (audio.bytes.byteLength > maxBytes)
    throw new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
}
