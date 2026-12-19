import { AppError } from '@/lib/errors'

import { isLiveModel, LIVE_MODELS, liveModelOrder, REALTIME_VOICES, retired } from './live-catalog'

import type { VoiceProvider } from './capabilities'
import type { Upstream } from './keys'

/** What the person may pick for a live call with one provider. */
export type RealtimeOptions = {
  provider: VoiceProvider
  models: string[]
  /** The provider's current model when the account has it, else its newest. */
  defaultModel: string
  voices: string[]
  defaultVoice: string
}

const PROVIDER_TIMEOUT_MS = 15_000
const GOOGLE_API = 'https://generativelanguage.googleapis.com/v1beta'
/** Pages of a Google list read at most, each of up to 1000 entries. */
const GOOGLE_MAX_PAGES = 5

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

/** The ids of the account's OpenAI models; a body that is not a model list is a provider failure. */
async function openaiModelIds(key: string, upstream: Upstream): Promise<string[]> {
  const answer = await askProvider(upstream, 'https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  })
  const data =
    typeof answer === 'object' && answer !== null && 'data' in answer ? answer.data : undefined

  if (
    !Array.isArray(data) ||
    !data.every((entry: unknown) => typeof (entry as { id?: unknown } | null)?.id === 'string')
  ) {
    throw unreachable()
  }

  return (data as { id: string }[]).map((entry) => entry.id)
}

/**
 * Every entry of a paged Google list. The key goes only in the `x-goog-api-key` header, never in
 * the URL; a body that is not the list is a provider failure.
 */
async function googleList(
  key: string,
  upstream: Upstream,
  path: string,
  field: string,
): Promise<Record<string, unknown>[]> {
  const entries: Record<string, unknown>[] = []
  const url = new URL(`${GOOGLE_API}/${path}`)

  url.searchParams.set('pageSize', '1000')
  for (let page = 0; page < GOOGLE_MAX_PAGES; page++) {
    const answer = await askProvider(upstream, url.toString(), {
      headers: { 'x-goog-api-key': key, Accept: 'application/json' },
    })

    if (typeof answer !== 'object' || answer === null) throw unreachable()
    const body = answer as Record<string, unknown>
    // Google leaves an empty list out of the answer.
    const list = body[field] ?? []

    if (!Array.isArray(list) || !list.every((entry) => typeof entry === 'object' && entry)) {
      throw unreachable()
    }
    entries.push(...(list as Record<string, unknown>[]))
    const next = body.nextPageToken ?? body.next_page_token

    if (typeof next !== 'string' || next === '') break
    url.searchParams.set('pageToken', next)
  }

  return entries
}

/** The ids of the account's Gemini models, named `models/<id>` in Google's list. */
async function googleModelIds(key: string, upstream: Upstream): Promise<string[]> {
  const names = (await googleList(key, upstream, 'models', 'models')).map((model) => model.name)

  if (!names.every((name) => typeof name === 'string')) throw unreachable()

  return (names as string[]).map((name) => name.replace(/^models\//u, ''))
}

/**
 * The Gemini Live voices this build offers that the account lists as prebuilt. When the list
 * cannot be read, no voice is offered on that read.
 */
export async function listGoogleLiveVoices(key: string, upstream: Upstream): Promise<string[]> {
  const listed = await googleList(key, upstream, 'voices?type=prebuilt', 'voices').catch(() => [])
  const ids = new Set(listed.map((voice) => voice.id))

  return (REALTIME_VOICES.google ?? []).filter((voice) => ids.has(voice))
}

/**
 * The live models of the account, newest first and without retired ones. The account's
 * list wins when it names any live model; otherwise the fixed list stands in for it.
 */
export async function listRealtimeModels(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream,
  now = new Date(),
): Promise<string[]> {
  const known = LIVE_MODELS[provider]

  if (!known) throw new AppError(404, 'not_found', 'Unknown voice provider')
  const listed =
    provider === 'google'
      ? await googleModelIds(key, upstream)
      : await openaiModelIds(key, upstream)
  const usable = (ids: readonly string[]) =>
    ids.filter((id) => isLiveModel(provider, id) && !retired(id, now))
  const live = usable(listed)

  return [...new Set(live.length > 0 ? live : usable(known))]
    .sort(liveModelOrder(provider))
    .slice(0, 50)
}

export async function realtimeOptions(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream,
  now = new Date(),
): Promise<RealtimeOptions> {
  const models = await listRealtimeModels(provider, key, upstream, now)

  if (models.length === 0) {
    throw new AppError(409, 'voice_no_realtime_model', 'This key has no model for live calls')
  }
  const voices =
    provider === 'google'
      ? await listGoogleLiveVoices(key, upstream)
      : [...(REALTIME_VOICES[provider] ?? [])]

  if (voices.length === 0) throw unreachable()
  const current = LIVE_MODELS[provider]?.[0] ?? ''

  return {
    provider,
    models,
    defaultModel: models.includes(current) ? current : (models[0] ?? ''),
    voices,
    defaultVoice: voices[0] ?? '',
  }
}

/** The most audio a preview may carry: a short sentence is far below it. */
export const PREVIEW_MAX_BYTES = 2 * 1024 * 1024
