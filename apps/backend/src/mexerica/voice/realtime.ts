import { AppError } from '@/lib/errors'

import { previewSentence } from './preview-sentence'

import type { VoiceProvider } from './capabilities'
import type { Upstream } from './keys'

/** What the person may pick for a live call with one provider. */
export type RealtimeOptions = {
  provider: VoiceProvider
  models: string[]
  /** The newest model the account has. */
  defaultModel: string
  voices: string[]
  defaultVoice: string
}

const PROVIDER_TIMEOUT_MS = 15_000

/** The voices each provider offers for live calls; the first is the default. */
export const REALTIME_VOICES: Partial<Record<VoiceProvider, readonly string[]>> = {
  openai: ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'],
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/u

/** A model the app picked, in the shape model ids have; the provider still decides if it exists. */
export function realtimeModelText(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !MODEL_ID.test(value)) {
    throw new AppError(422, 'voice_model_unavailable', 'This model is not available for live calls')
  }

  return value
}

export function realtimeVoiceText(provider: VoiceProvider, value: unknown): string {
  const voices = REALTIME_VOICES[provider] ?? []

  if (value === undefined || value === null || value === '') return voices[0] ?? ''
  if (typeof value !== 'string' || !voices.includes(value)) {
    throw new AppError(422, 'voice_voice_unavailable', 'This voice is not available')
  }

  return value
}

const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')

/** The provider's refusal as one of ours; its own text may echo the key, so it is never read. */
function refusal(status: number): AppError {
  if (status === 401) {
    return new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
  }
  // A working key without access to live voice keeps working for everything else.
  if (status === 403) {
    return new AppError(409, 'voice_no_realtime_model', 'This key has no model for live calls')
  }
  if (status === 429) {
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (status === 400 || status === 404) {
    return new AppError(
      422,
      'voice_model_unavailable',
      'This model is not available for live calls',
    )
  }

  return unreachable()
}

/** Reads a body up to `max` bytes; a declared or actual size above it is refused unread. */
async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length') ?? '')

  if ((Number.isFinite(length) && length > max) || !response.body) {
    await response.body?.cancel().catch(() => undefined)
    throw unreachable()
  }
  const body: ReadableStream<Uint8Array> = response.body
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
      throw unreachable()
    }
    parts.push(value)
  }

  return Buffer.concat(parts)
}

async function askProvider(
  upstream: Upstream,
  url: string,
  init: RequestInit,
  maxBytes = 1024 * 1024,
): Promise<unknown> {
  let response: Response

  try {
    response = await upstream(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw refusal(response.status)
  }
  const text = Buffer.from(await readCapped(response, maxBytes)).toString('utf8')

  try {
    return JSON.parse(text) as unknown
  } catch {
    throw unreachable()
  }
}

/** The conversational live families, with their numbered versions (and their mini) and dated
 * snapshots; translate, transcribe and other realtime models speak another protocol and are never
 * offered for calls. */
const OPENAI_CALL_MODEL =
  /^(?:gpt-realtime(?:-mini)?|gpt-4o(?:-mini)?-realtime-preview)(?:-\d+(?:\.\d+)*(?:-mini)?)?$/u
const OPENAI_SNAPSHOT = /-\d{4}-\d{2}-\d{2}$/u

/** Whether an OpenAI model id is a live (speech to speech) model a call can use. */
export const isOpenAIRealtimeModel = (id: string) =>
  OPENAI_CALL_MODEL.test(id.replace(OPENAI_SNAPSHOT, ''))

/** The live models of the account, newest first. */
export async function listRealtimeModels(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream,
): Promise<string[]> {
  if (provider !== 'openai') throw new AppError(404, 'not_found', 'Unknown voice provider')
  const answer = await askProvider(upstream, 'https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  })
  const data =
    typeof answer === 'object' && answer !== null && 'data' in answer ? answer.data : undefined

  // A body that is not the provider's model list says nothing about the key: a provider failure.
  if (
    !Array.isArray(data) ||
    !data.every(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { id?: unknown }).id === 'string',
    )
  ) {
    throw unreachable()
  }
  const models = (data as { id: string; created?: unknown }[])
    .filter((entry) => MODEL_ID.test(entry.id) && isOpenAIRealtimeModel(entry.id))
    .map((entry) => ({
      id: entry.id,
      created: typeof entry.created === 'number' ? entry.created : 0,
    }))

  models.sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))

  return [...new Set(models.map((model) => model.id))].slice(0, 50)
}

export async function realtimeOptions(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream,
): Promise<RealtimeOptions> {
  const models = await listRealtimeModels(provider, key, upstream)
  const voices = [...(REALTIME_VOICES[provider] ?? [])]

  if (models.length === 0) {
    throw new AppError(409, 'voice_no_realtime_model', 'This key has no model for live calls')
  }

  return { provider, models, defaultModel: models[0] ?? '', voices, defaultVoice: voices[0] ?? '' }
}

/** The most audio a preview may carry: a short sentence is far below it. */
export const PREVIEW_MAX_BYTES = 2 * 1024 * 1024

/** An ID3 tag or an MPEG audio frame sync: what an MP3 answer sent without an audio type starts with. */
const looksLikeMp3 = (audio: Uint8Array) =>
  (audio[0] === 0x49 && audio[1] === 0x44 && audio[2] === 0x33) ||
  (audio[0] === 0xff && ((audio[1] ?? 0) & 0xe0) === 0xe0)

/**
 * A short sample of a live voice, made with the person's key and handed straight back. The
 * provider's speech model reads it with the same voice; nothing is kept.
 */
export async function previewVoice(
  provider: VoiceProvider,
  key: string,
  voice: string,
  language: string,
  upstream: Upstream,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (provider !== 'openai') throw new AppError(404, 'not_found', 'Unknown voice provider')
  let response: Response

  try {
    response = await upstream('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice,
        input: previewSentence(language),
        response_format: 'mp3',
      }),
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
        : AbortSignal.timeout(30_000),
    })
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw response.status === 400 || response.status === 404
      ? unreachable()
      : refusal(response.status)
  }
  const type = response.headers.get('content-type')?.toLowerCase() ?? ''
  const untyped = type.startsWith('application/octet-stream')

  if (!type.startsWith('audio/') && !untyped) {
    await response.body?.cancel().catch(() => undefined)
    throw unreachable()
  }
  const audio = await readCapped(response, PREVIEW_MAX_BYTES)

  if (audio.byteLength === 0 || (untyped && !looksLikeMp3(audio))) throw unreachable()

  return audio
}
