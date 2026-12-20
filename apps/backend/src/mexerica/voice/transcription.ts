import { AppError } from '@/lib/errors'

import type { SttProvider, VoiceProvider } from './capabilities'
import type { Recording } from './transcription-upload'
import type { Upstream } from './keys'

/** How long the provider gets to transcribe: the apps wait 90 s for the answer. */
export const TRANSCRIPTION_TIMEOUT_MS = 85_000

/** The answer is a small JSON object; anything larger is not one. */
export const TRANSCRIPTION_MAX_ANSWER_BYTES = 1024 * 1024

/**
 * Each provider's speech-to-text call for a finished recording. Models are the providers' current
 * defaults and are checked again in the listening test.
 */
export const TRANSCRIPTION: Record<
  SttProvider,
  {
    model: string
    request: (key: string, audio: Recording, prompt?: string) => { url: string; init: RequestInit }
  }
> = {
  openai: {
    model: 'gpt-transcribe',
    request: (key, audio, prompt) => {
      const form = new FormData()

      form.append('model', TRANSCRIPTION.openai.model)
      if (prompt) form.append('prompt', prompt)
      form.append(
        'file',
        new Blob([audio.bytes], { type: audio.type }),
        `dictation.${audio.extension}`,
      )

      return {
        url: 'https://api.openai.com/v1/audio/transcriptions',
        init: { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form },
      }
    },
  },
  google: {
    model: 'gemini-3.5-transcribe',
    request: (key, audio) => ({
      url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
      init: {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: TRANSCRIPTION.google.model,
          store: false,
          input: [
            {
              type: 'audio',
              data: Buffer.from(audio.bytes).toString('base64'),
              mime_type: audio.type,
            },
          ],
        }),
      },
    }),
  },
  xai: {
    model: 'grok-voice-transcribe-2.0',
    request: (key, audio) => {
      const form = new FormData()

      form.append('model', TRANSCRIPTION.xai.model)
      // xAI reads only the fields that come before the file.
      form.append(
        'file',
        new Blob([audio.bytes], { type: audio.type }),
        `dictation.${audio.extension}`,
      )

      return {
        url: 'https://api.x.ai/v1/stt',
        init: { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form },
      }
    },
  },
}

export const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')

/** The answer's text and language, whatever shape each provider gives them. */
export function transcriptOf(
  provider: VoiceProvider,
  answer: unknown,
): { text: string; language: string | null } | null {
  if (!answer || typeof answer !== 'object') return null
  const reply = answer as {
    text?: unknown
    language?: unknown
    languages?: { code?: unknown }[]
    output_text?: unknown
    steps?: { content?: { type?: unknown; text?: unknown }[] }[]
  }
  // Chinese is named as the Nuphos dictation route names it, so the apps turn it into Traditional
  // characters on this path too; every other language keeps the provider's code.
  const language = (value: unknown) =>
    typeof value !== 'string' || !value
      ? null
      : /^(zh|cmn|yue|chinese|mandarin)(?:[-_].*)?$/iu.test(value)
        ? 'chinese'
        : value

  if (provider === 'google') {
    const text =
      typeof reply.output_text === 'string'
        ? reply.output_text
        : Array.isArray(reply.steps)
          ? reply.steps
              .flatMap((step) => (Array.isArray(step?.content) ? step.content : []))
              .filter((part) => part?.type === 'text' && typeof part.text === 'string')
              .map((part) => part.text as string)
              .join('')
          : undefined

    return typeof text === 'string' ? { text: text.trim(), language: null } : null
  }
  if (typeof reply.text !== 'string') return null

  return {
    text: reply.text.trim(),
    language:
      provider === 'openai'
        ? language(Array.isArray(reply.languages) ? reply.languages[0]?.code : undefined)
        : language(reply.language),
  }
}

/** Reads a small JSON answer, stopping once it passes the limit. */
export async function readAnswer(response: Response): Promise<unknown> {
  if (!response.body) return null
  const declared = Number(response.headers.get('content-length') ?? '')

  if (Number.isFinite(declared) && declared > TRANSCRIPTION_MAX_ANSWER_BYTES) {
    await response.body.cancel().catch(() => undefined)

    return null
  }
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
  const parts: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw unreachable()
    })

    if (done) break
    size += value.byteLength
    if (size > TRANSCRIPTION_MAX_ANSWER_BYTES) {
      await reader.cancel().catch(() => undefined)

      return null
    }
    parts.push(value)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown
  } catch {
    return null
  }
}

/**
 * Asks the provider for the text of a recording with the person's key. Nothing is kept; the
 * provider's own error text is never read or passed on.
 */
export async function transcribe(
  provider: SttProvider,
  key: string,
  audio: Recording,
  upstream: Upstream,
  prompt?: string,
  signal?: AbortSignal,
): Promise<{ text: string; language: string | null }> {
  const { url, init } = TRANSCRIPTION[provider].request(key, audio, prompt)
  let response: Response

  try {
    response = await upstream(url, {
      ...init,
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS)])
        : AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
    })
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401) {
      throw new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
    }
    // A key may be real yet not allowed this model: the key stays, other voice uses keep working.
    if (response.status === 403) {
      throw new AppError(
        409,
        'voice_provider_refused',
        'The provider refused voice to text for this key',
      )
    }
    if (response.status === 429) {
      throw new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
    }
    throw unreachable()
  }
  const transcript = transcriptOf(provider, await readAnswer(response))

  if (!transcript) throw unreachable()

  return transcript
}
