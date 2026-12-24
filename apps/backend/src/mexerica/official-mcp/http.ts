import { pinnedFetch } from '@/lib/net/safe-outbound'

import type { OfficialMcpGrant } from './store'

const TIMEOUT_MS = 15_000
const MAX_BYTES = 64 * 1024

/**
 * Why a provider exchange failed. `invalid_grant` makes the grant unusable; `invalid_client` means
 * the provider no longer knows our client; `limited` is a refusal for too many requests, with
 * nothing spent; `ambiguous` means the
 * request may have reached the provider (a rotating refresh token may be spent), so it is not
 * repeated; `overreach` is a grant whose permissions are not the ones asked, kept in `refused` only
 * so it can be revoked; `rejected` is a refusal or an answer outside the contract. The message never
 * carries the provider's body, codes or tokens.
 */
export class OfficialMcpOAuthError extends Error {
  constructor(
    readonly kind:
      | 'invalid_grant'
      | 'invalid_client'
      | 'limited'
      | 'ambiguous'
      | 'overreach'
      | 'rejected'
      | 'metadata',
    /** For `limited`: how long the provider asked to wait. */
    readonly retryAfterMs?: number,
  ) {
    super(`Official MCP authorization failed (${kind})`)
  }

  /** For `overreach`. Not enumerable, so a log of the error leaves the tokens out. */
  declare readonly refused?: OfficialMcpGrant

  static overreach(refused: OfficialMcpGrant) {
    return Object.defineProperty(new OfficialMcpOAuthError('overreach'), 'refused', {
      value: refused,
      enumerable: false,
    })
  }
}

export type OAuthFetch = (
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<Response>

export const defaultFetch: OAuthFetch = (url, init) => pinnedFetch(url, init)

export async function readJson(
  response: Response,
  maxBytes = MAX_BYTES,
): Promise<Record<string, unknown> | null> {
  const declared = Number(response.headers.get('content-length'))

  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {})

    return null
  }
  const reader = response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined

  if (!reader) return null
  const chunks: Uint8Array[] = []
  let length = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      length += value.byteLength
      if (length > maxBytes) return null
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))

    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** `Retry-After`, in seconds or as a date; null when absent or unreadable. */
export function retryAfterMs(headers: Headers, now = Date.now()): number | null {
  const value = headers.get('retry-after')?.trim()

  if (!value) return null
  const wait = /^\d+$/u.test(value) ? Number(value) * 1000 : Date.parse(value) - now

  return Number.isFinite(wait) ? Math.max(0, wait) : null
}

type Sent = {
  status: number
  body: Record<string, unknown> | null
  retryAfterMs: number | null
}

export async function send(
  fetchImpl: OAuthFetch,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Sent> {
  let response: Response

  try {
    response = await fetchImpl(url, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new OfficialMcpOAuthError('ambiguous')
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {})
    throw new OfficialMcpOAuthError('rejected')
  }

  return {
    status: response.status,
    body: await readJson(response),
    retryAfterMs: retryAfterMs(response.headers),
  }
}
