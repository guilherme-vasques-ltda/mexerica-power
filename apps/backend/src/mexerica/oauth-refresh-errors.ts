// Shared OAuth refresh-token error classification for BYOS connectors and MCP plugins.
//
// RFC 6749 specifies `invalid_grant` for a revoked or expired refresh token, but
// strict providers (e.g. X/Twitter and some MCP OAuth servers) respond with
// `invalid_request` or `invalid_token` instead. Configuration errors such as
// `invalid_client` and transient 5xx responses are never treated as user token
// revocation.

const REVOKED_REFRESH_ERROR_CODES: ReadonlySet<string> = new Set([
  'invalid_grant',
  'invalid_request',
  'invalid_token',
])

const OAUTH_ERROR_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/iu
const WWW_AUTHENTICATE_ERROR_PATTERN = /(?:^|[\s,])error=(?:"([^"]+)"|([^\s,;]+))/iu

function normalizeErrorCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()

  if (!normalized || !OAUTH_ERROR_CODE_PATTERN.test(normalized)) return undefined

  return normalized
}

/** Whether an OAuth token-endpoint error code indicates a revoked or expired refresh token. */
export function isRevokedRefreshError(errorCode: unknown): boolean {
  const normalized = normalizeErrorCode(errorCode)

  return normalized !== undefined && REVOKED_REFRESH_ERROR_CODES.has(normalized)
}

/**
 * Extract only a bounded OAuth `error` (or `code`) identifier from a JSON body
 * or parsed object. Never returns arbitrary upstream text, URLs or secrets.
 */
export function extractOAuthErrorCode(payload: unknown): string | undefined {
  let value: unknown = payload

  if (typeof value === 'string') {
    const trimmed = value.trim()

    if (!trimmed.startsWith('{')) return undefined
    try {
      value = JSON.parse(trimmed) as unknown
    } catch {
      return undefined
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as { error?: unknown; code?: unknown }

  return normalizeErrorCode(record.error) ?? normalizeErrorCode(record.code)
}

/** Extract an OAuth `error` parameter from an HTTP `WWW-Authenticate` header, if present. */
export function extractWwwAuthenticateErrorCode(
  header: string | null | undefined,
): string | undefined {
  if (!header) return undefined
  const match = WWW_AUTHENTICATE_ERROR_PATTERN.exec(header)

  return normalizeErrorCode(match?.[1] ?? match?.[2])
}

/**
 * Decide whether an OAuth refresh failure means the user's grant was revoked or
 * expired and requires reconnecting, as opposed to client misconfiguration
 * (`invalid_client`, `unauthorized_client`) or a transient/5xx failure.
 */
export function isRevokedRefreshFailure(
  status: number | undefined,
  errorCode: unknown,
  extraRevokedCodes?: ReadonlySet<string>,
): boolean {
  if (typeof errorCode === 'string' && errorCode.trim().length > 0) {
    const normalized = normalizeErrorCode(errorCode)

    if (!normalized) return false

    return (
      REVOKED_REFRESH_ERROR_CODES.has(normalized) || Boolean(extraRevokedCodes?.has(normalized))
    )
  }

  return status === 400 || status === 401
}
