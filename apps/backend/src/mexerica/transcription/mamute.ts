import { AppError } from '@/lib/errors'

import type { Upstream } from '@/mexerica/voice/keys'

/**
 * A link the provider signed for one upload. Only `requestUpload` makes one, from the provider's
 * authenticated answer, and it cannot be changed afterwards.
 */
export type SignedUpload = Readonly<{ uploadUrl: string; uploadKey: string }>

export type TranscriptState =
  | { status: 'pending'; id: string }
  | { status: 'done'; id: string; text: string; language: string | null; seconds: number | null }
  | { status: 'failed'; id: string; reason: 'insufficient_balance' | 'provider' }

const TIMEOUT_MS = 15_000
const MAX_TEXT = 200_000
const UPLOAD_KEY = /^[A-Za-z0-9._/-]{1,512}$/
const TRANSCRIPT_ID = /^[A-Za-z0-9-]{1,64}$/
/** The provider may inline word timings up to 4 MB; anything far larger is refused unread. */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const PENDING = new Set(['queued', 'processing'])
const FAILED = new Set(['error', 'failed'])
/**
 * The structure of the pre-signed formats accepted, S3 Signature V4 and Google Cloud Storage V4. It
 * is not proof of a valid signature: the link must also come from the provider's authenticated
 * answer and point to an allowed host.
 */
const FORMATS = [
  {
    prefix: 'X-Amz-',
    algorithm: 'AWS4-HMAC-SHA256',
    credential: /^[A-Za-z0-9]{16,128}\/(\d{8})\/[a-z0-9-]{1,32}\/s3\/aws4_request$/,
    signature: /^[0-9a-f]{64}$/,
  },
  {
    prefix: 'X-Goog-',
    algorithm: 'GOOG4-RSA-SHA256',
    credential: /^[^/\s]{1,256}\/(\d{8})\/[a-z0-9-]{1,32}\/storage\/goog4_request$/,
    signature: /^(?:[0-9a-f]{2}){128,512}$/,
  },
] as const
const SIGNED_AT = /^(\d{8})T\d{6}Z$/
const EXPIRES = /^[1-9]\d{0,5}$/
const MAX_EXPIRES_SECONDS = 604_800
const SIGNED_HEADERS = /^[a-z0-9-]+(?:;[a-z0-9-]+)*$/
const issued = new WeakSet<SignedUpload>()

function signed(url: URL): boolean {
  return FORMATS.some(({ prefix, algorithm, credential, signature }) => {
    const field = (name: string) => {
      const values = url.searchParams.getAll(prefix + name)

      return values.length === 1 ? values[0]! : null
    }
    const date = SIGNED_AT.exec(field('Date') ?? '')
    const scope = credential.exec(field('Credential') ?? '')
    const expires = field('Expires') ?? ''
    const headers = field('SignedHeaders') ?? ''

    return (
      field('Algorithm') === algorithm &&
      date !== null &&
      scope !== null &&
      scope[1] === date[1] &&
      EXPIRES.test(expires) &&
      Number(expires) <= MAX_EXPIRES_SECONDS &&
      SIGNED_HEADERS.test(headers) &&
      headers.split(';').includes('host') &&
      signature.test(field('Signature') ?? '')
    )
  })
}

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
    !signed(url)
  ) {
    throw refuse()
  }

  return url
}

/** Reads a JSON answer without ever holding more than `MAX_RESPONSE_BYTES` of it. */
export async function boundedJson(response: Response): Promise<{ data?: unknown } | null> {
  if (Number(response.headers.get('content-length') ?? 0) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw unavailable()
  }
  const reader = response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined

  if (!reader) return null
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      total += value.length
      if (total > MAX_RESPONSE_BYTES) throw unavailable()
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    throw unavailable()
  }
  try {
    return JSON.parse(Buffer.concat(chunks, total).toString('utf8')) as { data?: unknown } | null
  } catch {
    return null
  }
}

/** The error for a provider status other than 2xx; the status stays on it as `details`. */
function refusal(status: number) {
  if (status === 401 || status === 403)
    return new AppError(422, 'transcription_key_invalid', 'The provider did not accept this key')
  if (status === 402)
    return new AppError(402, 'transcription_no_balance', 'The provider account has no paid balance')

  return unavailable()
}

/** One call with the provider key, bounded in time and size; the translation client shares it. */
export async function call(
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
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel().catch(() => undefined)
    throw Object.assign(refusal(response.status), { details: { providerStatus: response.status } })
  }
  const body = await boundedJson(response)
  const data =
    body?.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null

  return { status: response.status, data }
}

/**
 * The checked link of an upload `requestUpload` made, checked once more against the operator's
 * hosts. Any other object, even one with the same fields, is refused.
 */
export function issuedUploadUrl(upload: SignedUpload, hosts: readonly string[]): URL {
  if (!issued.has(upload)) {
    throw new AppError(
      502,
      'transcription_upload_refused',
      'The provider gave an unexpected upload link',
    )
  }

  return signedUploadUrl(upload.uploadUrl, hosts)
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

  const upload: SignedUpload = Object.freeze({
    uploadUrl: signedUploadUrl(data?.uploadUrl, hosts).toString(),
    uploadKey,
  })

  issued.add(upload)

  return upload
}

/**
 * A transcript the provider described. A malformed answer, an unknown state or another transcript's
 * id is an error, never "still running" and never someone else's text.
 */
function stateOf(data: Record<string, unknown> | null, id?: string): TranscriptState {
  if (!data || typeof data.status !== 'string') throw unavailable()
  const given = data.id

  if (given !== undefined && (typeof given !== 'string' || !TRANSCRIPT_ID.test(given))) {
    throw unavailable()
  }
  if (id !== undefined && given !== undefined && given !== id) throw unavailable()
  const found = id ?? given

  if (typeof found !== 'string') throw unavailable()
  if (data.status === 'done') {
    const text = typeof data.text === 'string' ? data.text.slice(0, MAX_TEXT) : ''
    const language =
      typeof data.language === 'string' && /^[a-z]{2,3}$/.test(data.language) ? data.language : null
    const seconds =
      typeof data.durationSeconds === 'number' && Number.isFinite(data.durationSeconds)
        ? Math.max(0, Math.ceil(data.durationSeconds))
        : null

    return { status: 'done', id: found, text, language, seconds }
  }
  if (FAILED.has(data.status)) {
    const message = typeof data.error === 'string' ? data.error : ''

    return {
      status: 'failed',
      id: found,
      reason: message.startsWith('insufficient_balance') ? 'insufficient_balance' : 'provider',
    }
  }

  if (PENDING.has(data.status)) return { status: 'pending', id: found }
  throw unavailable()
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
