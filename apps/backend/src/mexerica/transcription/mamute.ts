import { AppError } from '@/lib/errors'

import type { Upstream } from '@/mexerica/voice/keys'

/** A link the provider signed for one upload: checked here before the bridge may PUT to it. */
export type SignedUpload = { uploadUrl: URL; uploadKey: string }

export type TranscriptState =
  | { status: 'pending'; id: string }
  | { status: 'done'; id: string; text: string; language: string | null; seconds: number | null }
  | { status: 'failed'; id: string; reason: 'insufficient_balance' | 'provider' }

const TIMEOUT_MS = 15_000
const MAX_TEXT = 200_000
const UPLOAD_KEY = /^[A-Za-z0-9._/-]{1,512}$/
const TRANSCRIPT_ID = /^[A-Za-z0-9-]{1,64}$/

const unavailable = () =>
  new AppError(
    502,
    'transcription_provider_unreachable',
    'Could not reach the transcription provider',
  )

/**
 * The only addresses media may go to: https on port 443, a host the operator listed, no
 * credentials, and the query signature the provider added. Anything else is refused before the
 * bridge hears of it.
 */
export function signedUploadUrl(value: unknown, hosts: readonly string[]): URL {
  const refuse = () =>
    new AppError(502, 'transcription_upload_refused', 'The provider gave an unexpected upload link')

  if (typeof value !== 'string' || value.length > 4096) throw refuse()
  let url: URL

  try {
    url = new URL(value)
  } catch {
    throw refuse()
  }
  if (
    url.protocol !== 'https:' ||
    (url.port !== '' && url.port !== '443') ||
    url.username ||
    url.password ||
    url.hash ||
    !hosts.includes(url.hostname) ||
    url.searchParams.size === 0
  ) {
    throw refuse()
  }

  return url
}

async function call(
  upstream: Upstream,
  url: string,
  key: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  let response: Response

  try {
    response = await upstream(url, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: key,
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw unavailable()
  }
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => undefined)
    throw new AppError(422, 'transcription_key_invalid', 'The provider did not accept this key')
  }
  if (response.status === 402) {
    await response.body?.cancel().catch(() => undefined)
    throw new AppError(402, 'transcription_no_balance', 'The provider account has no paid balance')
  }
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel().catch(() => undefined)
    throw unavailable()
  }
  const body = (await response.json().catch(() => null)) as { data?: unknown } | null
  const data =
    body?.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null

  return { status: response.status, data }
}

/** Asks the provider for a one-time upload link and checks it against the operator's hosts. */
export async function requestUpload(
  apiUrl: string,
  key: string,
  hosts: readonly string[],
  upstream: Upstream = fetch,
): Promise<SignedUpload> {
  const { data } = await call(upstream, `${apiUrl}/v1/transcripts/upload`, key, { method: 'POST' })
  const uploadKey = data?.uploadKey

  if (typeof uploadKey !== 'string' || !UPLOAD_KEY.test(uploadKey)) throw unavailable()

  return { uploadUrl: signedUploadUrl(data?.uploadUrl, hosts), uploadKey }
}

function stateOf(data: Record<string, unknown> | null, id?: string): TranscriptState {
  const found = typeof data?.id === 'string' && TRANSCRIPT_ID.test(data.id) ? data.id : id

  if (!found) throw unavailable()
  if (data?.status === 'done') {
    const text = typeof data.text === 'string' ? data.text.slice(0, MAX_TEXT) : ''
    const language =
      typeof data.language === 'string' && /^[a-z]{2,3}$/.test(data.language) ? data.language : null
    const seconds =
      typeof data.durationSeconds === 'number' && Number.isFinite(data.durationSeconds)
        ? Math.max(0, Math.ceil(data.durationSeconds))
        : null

    return { status: 'done', id: found, text, language, seconds }
  }
  if (data?.status === 'error' || data?.status === 'failed') {
    const message = typeof data.error === 'string' ? data.error : ''

    return {
      status: 'failed',
      id: found,
      reason: message.startsWith('insufficient_balance') ? 'insufficient_balance' : 'provider',
    }
  }

  return { status: 'pending', id: found }
}

/** Starts the transcript of what was uploaded; it answers at once and is read later. */
export async function createTranscript(
  apiUrl: string,
  key: string,
  uploadKey: string,
  upstream: Upstream = fetch,
): Promise<TranscriptState> {
  const { data } = await call(upstream, `${apiUrl}/v1/transcripts?wait=false`, key, {
    method: 'POST',
    body: { uploadKey },
  })

  return stateOf(data)
}

export async function readTranscript(
  apiUrl: string,
  key: string,
  id: string,
  upstream: Upstream = fetch,
): Promise<TranscriptState> {
  if (!TRANSCRIPT_ID.test(id)) throw unavailable()
  const { data } = await call(upstream, `${apiUrl}/v1/transcripts/${id}`, key)

  return stateOf(data, id)
}
