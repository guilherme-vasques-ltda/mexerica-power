import { AppError } from '@/lib/errors'

import type { SttProvider, VoiceProvider } from './capabilities'
import type { DictationHints } from './dictation-hints'
import type { Recording } from './transcription-upload'
import type { Upstream } from './keys'

/** How long the provider gets to transcribe: the apps wait 90 s for the answer. */
export const TRANSCRIPTION_TIMEOUT_MS = 85_000

/** The answer is a small JSON object; anything larger is not one. */
export const TRANSCRIPTION_MAX_ANSWER_BYTES = 1024 * 1024
const GOOGLE_TRANSCRIPTION_MODEL = 'gemini-3.5-transcribe'

export function googleTranscriptionRequest(
  key: string,
  audio: Recording,
  hints?: DictationHints,
  model: typeof GOOGLE_TRANSCRIPTION_MODEL | 'gemini-transcribe-1' = GOOGLE_TRANSCRIPTION_MODEL,
) {
  return {
    url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    init: {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        store: false,
        input: [
          {
            type: 'audio',
            data: Buffer.from(audio.bytes).toString('base64'),
            mime_type: audio.type,
          },
        ],
        ...(hints && {
          generation_config: {
            transcription_config: {
              mode: { type: 'verbatim' },
              ...(hints.language && { language_codes: [hints.language] }),
              ...(hints.vocabulary.length && { custom_vocabulary: hints.vocabulary }),
            },
          },
        }),
      }),
    },
  }
}

function openAITranscriptionForm(file: File, prompt?: string): FormData {
  const form = new FormData()

  form.append('model', TRANSCRIPTION.openai.model)
  if (prompt) form.append('prompt', prompt)
  form.append('file', file)

  return form
}

/**
 * Each provider's speech-to-text call for a finished recording. Models are the providers' current
 * defaults and are checked again in the listening test.
 */
export const TRANSCRIPTION: Record<
  SttProvider,
  {
    model: string
    request: (
      key: string,
      audio: Recording,
      prompt?: string,
      hints?: DictationHints,
    ) => {
      url: string
      init: RequestInit
    }
  }
> = {
  openai: {
    model: 'gpt-transcribe',
    request: (key, audio, prompt) => ({
      url: 'https://api.openai.com/v1/audio/transcriptions',
      init: {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: openAITranscriptionForm(
          new File([audio.bytes], `dictation.${audio.extension}`, { type: audio.type }),
          prompt,
        ),
      },
    }),
  },
  google: {
    model: GOOGLE_TRANSCRIPTION_MODEL,
    request: (key, audio, _prompt, hints) => googleTranscriptionRequest(key, audio, hints),
  },
  xai: {
    model: 'grok-voice-transcribe-2.0',
    request: (key, audio, _prompt, hints) => {
      const form = new FormData()

      form.append('model', TRANSCRIPTION.xai.model)
      if (hints?.language) form.append('language', hints.language)
      for (const term of hints?.vocabulary ?? []) form.append('keyterm', term)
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

function transcriptionLanguage(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null

  return /^(zh|cmn|yue|chinese|mandarin)(?:[-_].*)?$/iu.test(value) ? 'chinese' : value
}

function openAITranscriptOf(answer: unknown): { text: string; language: string | null } | null {
  if (!answer || typeof answer !== 'object') return null
  const { text, languages, language } = answer as {
    text?: unknown
    languages?: { code?: unknown }[]
    language?: unknown
  }

  return typeof text === 'string'
    ? {
        text,
        language: transcriptionLanguage(Array.isArray(languages) ? languages[0]?.code : language),
      }
    : null
}

/** The answer's text and language, whatever shape each provider gives them. */
export function transcriptOf(
  provider: VoiceProvider,
  answer: unknown,
): { text: string; language: string | null } | null {
  if (provider === 'openai') {
    const transcript = openAITranscriptOf(answer)

    return transcript && { text: transcript.text.trim(), language: transcript.language }
  }
  if (!answer || typeof answer !== 'object') return null
  const reply = answer as {
    text?: unknown
    language?: unknown
    output_text?: unknown
    steps?: { type?: string; content?: { type?: unknown; text?: unknown }[] }[]
  }

  if (provider === 'google') {
    const text =
      typeof reply.output_text === 'string'
        ? reply.output_text
        : Array.isArray(reply.steps)
          ? reply.steps
              .filter((step) => step && (step.type === undefined || step.type === 'model_output'))
              .flatMap((step) => (Array.isArray(step?.content) ? step.content : []))
              .filter((part) => part?.type === 'text' && typeof part.text === 'string')
              .map((part) => part.text as string)
              .join('')
          : undefined

    return typeof text === 'string' ? { text: text.trim(), language: null } : null
  }
  if (typeof reply.text !== 'string') return null

  return { text: reply.text.trim(), language: transcriptionLanguage(reply.language) }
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

const teamLanguageNames = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' })

export async function transcribeTeamRecording(
  baseUrl: string,
  key: string,
  file: File,
  prompt: string | undefined,
  signal: AbortSignal,
): Promise<{ text: string; language: string | null }> {
  const form = openAITranscriptionForm(file, prompt)

  form.set('response_format', 'json')
  form.set('chunking_strategy', 'auto')
  const response = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body: form,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  }).catch(() => null)

  if (response && !response.ok) await response.body?.cancel().catch(() => null)
  const transcript = response?.ok
    ? openAITranscriptOf(await readAnswer(response).catch(() => null))
    : null

  if (!transcript) {
    throw new AppError(503, 'transcription_failed', "The recording couldn't be transcribed.")
  }
  const { text, language } = transcript
  const code = language?.match(/^([a-z]{2,3})(?:[-_][a-z0-9-]+)?$/iu)?.[1]

  return {
    text,
    language: code ? (teamLanguageNames.of(code)?.toLowerCase() ?? language) : language,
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
  hints?: DictationHints,
): Promise<{ text: string; language: string | null }> {
  const { url, init } = TRANSCRIPTION[provider].request(key, audio, prompt, hints)
  const timeout = AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS)
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response

  deadline.throwIfAborted()
  try {
    response = await upstream(url, {
      ...init,
      redirect: 'error',
      signal: deadline,
    })
  } catch {
    signal?.throwIfAborted()
    if (timeout.aborted)
      throw new AppError(504, 'voice_provider_timeout', 'The voice provider took too long')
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

  signal?.throwIfAborted()
  if (!transcript) throw unreachable()

  return transcript
}
