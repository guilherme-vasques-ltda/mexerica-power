// What an OpenRouter key has left, asked of OpenRouter by the computer that holds the key
// (MEP-794). One GET to the key's own `/key` route, the same one Test connection proves a key
// on (provider-key-proof.ts); only allowlisted figures leave this file, never the key, its label
// or OpenRouter's own words.

import {
  CONNECT_AI_PROVIDERS,
  connectAiProviderFor,
  withoutTrailingSlash,
} from '../../../src/mexerica/connect-ai/catalog.ts'

import { nodeFetch } from '../chromium-fetch.ts'

import { compatibleHeaders } from './compatible-provider-bridge.ts'

const OPENROUTER = CONNECT_AI_PROVIDERS.find((provider) => provider.id === 'openrouter')

/** Always this address: a saved connection's own only decides whether it is OpenRouter. */
export const OPENROUTER_KEY_URL = `${withoutTrailingSlash(OPENROUTER?.baseUrl ?? '')}${OPENROUTER?.keyProof ?? ''}`
/** Whether a saved address is OpenRouter's own, as its Connect your AI card saves it. */
export const isOpenRouterUrl = (baseUrl: string) =>
  connectAiProviderFor(baseUrl)?.id === 'openrouter'
export const OPENROUTER_TIMEOUT_MS = 5_000
export const OPENROUTER_MAX_BODY_BYTES = 64 * 1024
/** However long OpenRouter asks to wait, the next try is never further away than this. */
export const OPENROUTER_MAX_RETRY_AFTER_MS = 60 * 60_000

export type OpenRouterUsageData = {
  limit?: number | null
  limit_remaining?: number | null
  limit_reset?: 'daily' | 'weekly' | 'monthly' | null
  usage?: number
  usage_daily?: number
  usage_weekly?: number
  usage_monthly?: number
  include_byok_in_limit?: boolean
  byok_usage?: number
  byok_usage_daily?: number
  byok_usage_weekly?: number
  byok_usage_monthly?: number
  is_free_tier?: boolean
  free_model_daily_requests?: { limit: number; remaining?: number; used?: number }
}

export type OpenRouterReadError =
  | 'unauthorized'
  | 'forbidden'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'invalid_response'
  | 'unavailable'

export type OpenRouterReadResult =
  | { ok: true; data: OpenRouterUsageData }
  | { ok: false; reason: OpenRouterReadError; retryAfterMs?: number; discardPrevious?: true }

export type OpenRouterUsageDeps = { fetchImpl: typeof fetch; now: () => number }

const SPEND_FIELDS = [
  'usage',
  'usage_daily',
  'usage_weekly',
  'usage_monthly',
  'byok_usage',
  'byok_usage_daily',
  'byok_usage_weekly',
  'byok_usage_monthly',
] as const

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function freeDaily(value: unknown): OpenRouterUsageData['free_model_daily_requests'] {
  if (!value || typeof value !== 'object') return undefined
  const { limit, remaining, used } = value as Record<string, unknown>

  if (!count(limit) || limit === 0) return undefined

  return {
    limit,
    ...(count(remaining) ? { remaining } : {}),
    ...(count(used) ? { used } : {}),
  }
}

/** OpenRouter's `data`, narrowed to the figures the quota reads; undefined when it is not one. */
export function sanitizeOpenRouterUsage(body: unknown): OpenRouterUsageData | undefined {
  const data = (body as { data?: unknown } | null)?.data

  if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined
  const raw = data as Record<string, unknown>
  const out: OpenRouterUsageData = {}

  if (raw.limit === null || finite(raw.limit)) out.limit = raw.limit
  if (raw.limit_remaining === null || finite(raw.limit_remaining))
    out.limit_remaining = raw.limit_remaining
  if (
    raw.limit_reset === null ||
    raw.limit_reset === 'daily' ||
    raw.limit_reset === 'weekly' ||
    raw.limit_reset === 'monthly'
  )
    out.limit_reset = raw.limit_reset
  for (const field of SPEND_FIELDS) {
    const value = raw[field]

    if (finite(value) && value >= 0) out[field] = value
  }
  if (typeof raw.include_byok_in_limit === 'boolean')
    out.include_byok_in_limit = raw.include_byok_in_limit
  if (typeof raw.is_free_tier === 'boolean') out.is_free_tier = raw.is_free_tier
  const daily = freeDaily(raw.free_model_daily_requests)

  if (daily) out.free_model_daily_requests = daily

  return out
}

/** `Retry-After` as seconds or an HTTP date, bounded; undefined when it says nothing usable. */
export function retryAfterMs(header: string | null, now: number): number | undefined {
  const value = header?.trim()

  if (!value) return undefined
  let delay: number

  if (/^\d+$/u.test(value)) delay = Number(value) * 1000
  else if (/^[a-z]{3,9}[, ]/iu.test(value)) delay = Date.parse(value) - now
  else return undefined

  return delay > 0 ? Math.min(delay, OPENROUTER_MAX_RETRY_AFTER_MS) : undefined
}

/** The body as text, or undefined once it grows past the limit. */
async function boundedText(response: Response): Promise<string | undefined> {
  const declared = Number(response.headers.get('content-length'))

  if (declared > OPENROUTER_MAX_BODY_BYTES) {
    void response.body?.cancel().catch(() => {})

    return undefined
  }
  if (!response.body) return ''
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    const chunk = value

    size += chunk.byteLength
    if (size > OPENROUTER_MAX_BODY_BYTES) {
      void reader.cancel().catch(() => {})

      return undefined
    }
    chunks.push(chunk)
  }

  return Buffer.concat(chunks).toString('utf8')
}

const failed = (reason: OpenRouterReadError, retry?: number): OpenRouterReadResult => ({
  ok: false,
  reason,
  ...(retry === undefined ? {} : { retryAfterMs: retry }),
})

const timedOut = (error: unknown) =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')

/** One read of the key, never retried here; the sampler decides when to ask again. */
export async function readOpenRouterUsage(
  key: string,
  deps: OpenRouterUsageDeps = { fetchImpl: nodeFetch, now: Date.now },
): Promise<OpenRouterReadResult> {
  if (!OPENROUTER?.keyProof) return failed('unavailable')
  let response: Response

  try {
    response = await deps.fetchImpl(OPENROUTER_KEY_URL, {
      method: 'GET',
      headers: { ...compatibleHeaders('openai-chat', key), accept: 'application/json' },
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
    })
  } catch (error) {
    return failed(timedOut(error) ? 'timeout' : 'network')
  }
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => {})
    if (response.status === 401) return failed('unauthorized')
    if (response.status === 402) return { ok: false, reason: 'unavailable', discardPrevious: true }
    if (response.status === 403) return failed('forbidden')
    if (response.status === 429)
      return failed('rate_limited', retryAfterMs(response.headers.get('retry-after'), deps.now()))

    // A redirect (never followed), 204, 5xx: nothing to read this time.
    return failed('unavailable')
  }
  try {
    const text = await boundedText(response)
    const data = text === undefined ? undefined : sanitizeOpenRouterUsage(JSON.parse(text))

    return data ? { ok: true, data } : failed('invalid_response')
  } catch (error) {
    return failed(timedOut(error) ? 'timeout' : 'invalid_response')
  }
}
