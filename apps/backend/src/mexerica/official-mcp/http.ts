import { pinnedFetch } from '@/lib/net/safe-outbound'

const TIMEOUT_MS = 15_000
const MAX_BYTES = 64 * 1024

/**
 * Why a provider exchange failed. `invalid_grant` makes the grant unusable; `ambiguous` means the
 * request may have reached the provider (a rotating refresh token may be spent), so it is not
 * repeated; `rejected` is a refusal or an answer outside the contract. Never carries the
 * provider's body, codes or tokens.
 */
export class OfficialMcpOAuthError extends Error {
  constructor(readonly kind: 'invalid_grant' | 'ambiguous' | 'rejected' | 'metadata') {
    super(`Official MCP authorization failed (${kind})`)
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

type Sent = { status: number; body: Record<string, unknown> | null }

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

  return { status: response.status, body: await readJson(response) }
}
