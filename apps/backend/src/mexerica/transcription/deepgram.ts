// Deepgram, the second transcription provider (MEP-944), on the person's own key only. The file goes
// in the body of one request and the text comes back in its answer: there is no signed upload, so
// the bytes leave from this server, never from the WhatsApp bridge, and the key never leaves it.
// Every request opts out of Deepgram's model improvement, so it keeps the audio and the text only
// while it processes them. The provider's own error text is never read or passed on.
import { AppError } from '@/lib/errors'

import { boundedJson } from './mamute'

import type { Upstream, VoiceKeyStatus } from '@/mexerica/voice/keys'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

export const DEEPGRAM_API = 'https://api.deepgram.com'
/** Nova-3, the language found from the audio, and no retention past the request. */
export const DEEPGRAM_LISTEN =
  '/v1/listen?model=nova-3&detect_language=true&smart_format=true&punctuate=true&mip_opt_out=true'

/** Below the worker's lease, so a lease never ends while Deepgram still works on a file. */
export const DEEPGRAM_MS = 5 * 60_000
const CHECK_MS = 10_000
const MAX_TEXT = 200_000
const LANGUAGE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/

export type DeepgramText = { text: string; language: string | null; seconds: number | null }

const error = (status: ContentfulStatusCode, code: string, message: string) =>
  new AppError(status, code, message)
const unreachable = () =>
  error(502, 'transcription_provider_unreachable', 'Could not reach the transcription provider')

/** What a refusal means, from its status alone. */
export function deepgramRefusal(status: number): AppError {
  if (status === 401 || status === 403) {
    return error(422, 'transcription_key_invalid', 'The provider did not accept this key')
  }
  if (status === 402) {
    return error(402, 'transcription_no_balance', 'The provider account has no credit left')
  }
  if (status === 429) {
    return error(429, 'transcription_provider_limited', 'The provider is limiting requests')
  }
  if (status === 413) {
    return error(413, 'transcription_file_too_large', 'The file is too large for the provider')
  }
  if (status === 400 || status === 415) {
    return error(422, 'transcription_media_invalid', 'The provider did not accept this file')
  }

  return unreachable()
}

const timedOut = (signal: AbortSignal) =>
  signal.aborted && (signal.reason as { name?: unknown } | undefined)?.name === 'TimeoutError'

/**
 * Asks Deepgram whether the key works, by listing the key's projects. Only the outcome comes back:
 * the answer is never read, logged or passed on.
 */
export async function checkDeepgramKey(
  key: string,
  upstream: Upstream = fetch,
): Promise<VoiceKeyStatus> {
  let status: number

  try {
    const response = await upstream(`${DEEPGRAM_API}/v1/projects`, {
      headers: { Accept: 'application/json', Authorization: `Token ${key}` },
      redirect: 'error',
      signal: AbortSignal.timeout(CHECK_MS),
    })

    status = response.status
    await response.body?.cancel().catch(() => undefined)
  } catch {
    throw unreachable()
  }
  if (status >= 200 && status < 300) return 'ok'
  if (status === 401 || status === 403) return 'invalid'
  if (status === 429) throw deepgramRefusal(429)

  throw unreachable()
}

const record = (value: unknown) =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : null

/** The text, language and length of a done answer; anything malformed is the provider's failure. */
export function deepgramText(answer: unknown): DeepgramText {
  const results = record(record(answer)?.results)
  const channel = record(Array.isArray(results?.channels) ? results.channels[0] : null)
  const best = record(Array.isArray(channel?.alternatives) ? channel.alternatives[0] : null)

  if (typeof best?.transcript !== 'string') throw unreachable()
  const language = channel?.detected_language
  const duration = record(record(answer)?.metadata)?.duration

  return {
    text: best.transcript.slice(0, MAX_TEXT),
    language: typeof language === 'string' && LANGUAGE.test(language) ? language : null,
    seconds:
      typeof duration === 'number' && Number.isFinite(duration) && duration >= 0
        ? Math.ceil(duration)
        : null,
  }
}

/**
 * Sends one file and waits for its text, within `signal` and DEEPGRAM_MS. A refusal throws its own
 * code; a timeout throws `transcription_timeout`.
 */
export async function deepgramTranscribe(
  key: string,
  file: { size: number; contentType: string | null; body: ReadableStream<Uint8Array> },
  signal: AbortSignal,
  upstream: Upstream = fetch,
): Promise<DeepgramText> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(DEEPGRAM_MS)])
  let response: Response

  try {
    response = await upstream(`${DEEPGRAM_API}${DEEPGRAM_LISTEN}`, {
      method: 'POST',
      body: file.body,
      headers: {
        Accept: 'application/json',
        Authorization: `Token ${key}`,
        'Content-Type': file.contentType ?? 'application/octet-stream',
        'Content-Length': String(file.size),
      },
      redirect: 'error',
      duplex: 'half',
      signal: deadline,
    })
  } catch (failure) {
    await file.body.cancel().catch(() => null)
    if (timedOut(deadline)) {
      throw error(504, 'transcription_timeout', 'The provider took too long')
    }
    if (signal.aborted) throw failure
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw deepgramRefusal(response.status)
  }

  return deepgramText(await boundedJson(response))
}
