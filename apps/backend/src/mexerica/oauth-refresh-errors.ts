// Shared OAuth refresh-token error classification for BYOS connectors and MCP plugins.
//
// Transient / network / rate-limit statuses (0, 408, 429, >=500, 3xx) are ALWAYS
// evaluated first and never treated as user grant revocation, even if an error
// code appears in the body. Bare 400/401 responses without an explicit OAuth
// error code are never treated as revocation either.
//
// RFC 6749 specifies `invalid_grant` for a revoked or expired refresh token, and
// RFC 6750 specifies `invalid_token` for an expired/revoked token. Strict
// providers (e.g. X/Twitter) sometimes return `invalid_request` for a revoked
// refresh token, but RFC 6749 also uses `invalid_request` for malformed client
// requests — so `invalid_request` is treated as revocation ONLY when
// `error_description` explicitly evidences token/grant invalidation or expiry
// and does not point to a client/parameter/scope error.

const UNCONDITIONAL_REVOKED_CODES: ReadonlySet<string> = new Set(['invalid_grant', 'invalid_token'])

const MAX_ERROR_DESCRIPTION_LENGTH = 512
const OAUTH_ERROR_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/iu
const WWW_AUTHENTICATE_ERROR_PATTERN = /(?:^|[\s,])error=(?:"([^"]+)"|([^\s,;]+))/iu
const WWW_AUTHENTICATE_DESC_PATTERN = /(?:^|[\s,])error_description="([^"]{1,512})"/iu

const EXACT_REVOKED_DESCRIPTIONS: ReadonlySet<string> = new Set([
  'value passed for the token was invalid',
  'token has been expired or revoked',
  'the provided authorization grant is invalid expired or revoked',
  'the provided refresh token is invalid',
  'the provided refresh token is expired',
  'the provided refresh token has expired',
  'the provided refresh token was revoked',
  'the provided refresh token has been revoked',
])
const AFFIRMATIVE_REVOCATION_PATTERNS: readonly RegExp[] = [
  /^(?:the )?(?:refresh |access )?(?:token|grant) (?:is|was|has) (?:revoked|expired|invalid|invalidated|inactive|rotated)$/u,
  /^(?:the )?(?:refresh |access )?(?:token|grant) (?:has|had) (?:already )?been (?:revoked|expired|invalidated|rotated|used)$/u,
  /^(?:the )?(?:refresh |access )?(?:token|grant) (?:is|was) (?:no longer valid|not found|unrecognized|unknown)$/u,
  /^(?:the )?(?:refresh |access )?(?:token|grant) (?:is|was) (?:expired or revoked|revoked or expired|invalid or expired|expired or invalid)$/u,
  /^(?:the )?(?:refresh |access )?(?:token|grant) (?:was|has been) revoked by (?:the )?user$/u,
  /^(?:the )?(?:refresh |access )?(?:token|grant) (?:revoked|expired|invalid|invalidated|inactive|rotated|not found|no longer valid)$/u,
  /^(?:revoked|expired|invalid|invalidated|inactive|unrecognized) (?:refresh |access )?(?:token|grant)$/u,
]

function normalizeErrorCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()

  if (!normalized || !OAUTH_ERROR_CODE_PATTERN.test(normalized)) return undefined

  return normalized
}

function parseJsonObject(payload: unknown): Record<string, unknown> | undefined {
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

  return value as Record<string, unknown>
}

/** Whether an HTTP status represents a transient, network, redirect or server failure. */
export function isTransientRefreshStatus(status: number | undefined): boolean {
  if (status === undefined || !Number.isFinite(status) || status <= 0) return true
  if (status === 408 || status === 429 || status >= 500) return true

  return status >= 300 && status < 400
}

/**
 * Whether an `error_description` matches a complete, unambiguous affirmative
 * revocation/expiry message for a token or grant (never arbitrary substrings,
 * negated statements, or malformed parameter/request errors).
 */
export function isRevokedTokenDescription(description: unknown): boolean {
  if (typeof description !== 'string' || description.length > MAX_ERROR_DESCRIPTION_LENGTH) {
    return false
  }
  const trimmed = description.trim()

  if (!trimmed) return false
  let text = trimmed
    .toLowerCase()
    .replaceAll(/[_-]+/g, ' ')
    .replaceAll(/[,;]+/g, ' ')
    .replaceAll(/\s+/g, ' ')

  while (text.endsWith('.') || text.endsWith('!')) {
    text = text.slice(0, -1).trimEnd()
  }

  if (!text) return false
  if (EXACT_REVOKED_DESCRIPTIONS.has(text)) return true

  return AFFIRMATIVE_REVOCATION_PATTERNS.some((pattern) => pattern.test(text))
}

/**
 * Whether an OAuth token-endpoint error code indicates a revoked or expired
 * refresh token. `invalid_request` requires explicit token/grant revocation
 * evidence in `errorDescription` so malformed client requests are not misclassified.
 */
export function isRevokedRefreshError(errorCode: unknown, errorDescription?: unknown): boolean {
  const normalized = normalizeErrorCode(errorCode)

  if (!normalized) return false
  if (UNCONDITIONAL_REVOKED_CODES.has(normalized)) return true
  if (normalized === 'invalid_request') return isRevokedTokenDescription(errorDescription)

  return false
}

/**
 * Extract only a bounded OAuth `error` (or `code`) identifier from a JSON body
 * or parsed object. Never returns arbitrary upstream text, URLs or secrets.
 */
export function extractOAuthErrorCode(payload: unknown): string | undefined {
  const record = parseJsonObject(payload)

  if (!record) return undefined

  return normalizeErrorCode(record.error) ?? normalizeErrorCode(record.code)
}

/**
 * Extract a bounded `error_description` (for internal classification only;
 * never surface upstream descriptions directly to users or agents).
 */
export function extractOAuthErrorDescription(payload: unknown): string | undefined {
  const record = parseJsonObject(payload)

  if (!record) return undefined
  const raw =
    typeof record.error_description === 'string' ? record.error_description : record.detail

  if (typeof raw !== 'string' || raw.length > MAX_ERROR_DESCRIPTION_LENGTH) return undefined
  const trimmed = raw.trim()

  return trimmed || undefined
}

/** Extract an OAuth `error` parameter from an HTTP `WWW-Authenticate` header, if present. */
export function extractWwwAuthenticateErrorCode(
  header: string | null | undefined,
): string | undefined {
  if (!header) return undefined
  const match = WWW_AUTHENTICATE_ERROR_PATTERN.exec(header)

  return normalizeErrorCode(match?.[1] ?? match?.[2])
}

/** Extract an OAuth `error_description` parameter from an HTTP `WWW-Authenticate` header. */
export function extractWwwAuthenticateErrorDescription(
  header: string | null | undefined,
): string | undefined {
  if (!header) return undefined
  const match = WWW_AUTHENTICATE_DESC_PATTERN.exec(header)
  const raw = match?.[1]

  if (!raw || raw.length > MAX_ERROR_DESCRIPTION_LENGTH) return undefined
  const trimmed = raw.trim()

  return trimmed || undefined
}

export type RevokedRefreshFailureInput = {
  status: number | undefined
  errorCode: unknown
  errorDescription?: unknown
  extraRevokedCodes?: ReadonlySet<string>
  /** True only for providers like GitHub that return OAuth errors inside HTTP 200 JSON. */
  allowHttp200Error?: boolean
}

/**
 * Decide whether an OAuth refresh failure means the user's grant was revoked or
 * expired and requires reconnecting.
 *
 * Evaluates transient HTTP/network status FIRST (408, 429, >=500, 0/undefined,
 * 3xx), requires an explicit OAuth error code (never treating bare 400/401 as
 * revocation), and rejects client configuration errors (`invalid_client`, etc.).
 */
export function isRevokedRefreshFailure(input: RevokedRefreshFailureInput): boolean {
  const { status } = input

  if (status === undefined || isTransientRefreshStatus(status)) return false
  const allowedStatus =
    status === 400 ||
    status === 401 ||
    (Boolean(input.allowHttp200Error) && status >= 200 && status < 300)

  if (!allowedStatus) return false
  const code = normalizeErrorCode(input.errorCode)

  if (!code) return false
  if (input.extraRevokedCodes?.has(code)) return true

  return isRevokedRefreshError(code, input.errorDescription)
}

/** Check a raw OAuth token-endpoint HTTP response (status + parsed JSON body) for revocation. */
export function isRevokedTokenResponse(status: number | undefined, body: unknown): boolean {
  return isRevokedRefreshFailure({
    status,
    errorCode: extractOAuthErrorCode(body),
    errorDescription: extractOAuthErrorDescription(body),
  })
}

/** Check an error object carrying optional `status`, `code`, and `errorDescription` fields. */
export function isRevokedRefreshErrorObject(
  error: unknown,
  options?: {
    extraRevokedCodes?: ReadonlySet<string>
    allowHttp200Error?: boolean
    fallbackMessageCode?: string
  },
): boolean {
  const record = error as {
    status?: unknown
    code?: unknown
    errorDescription?: unknown
    message?: unknown
  } | null
  const status = typeof record?.status === 'number' ? record.status : undefined
  let errorCode =
    typeof record?.code === 'string' && record.code.trim().length > 0 ? record.code : undefined

  if (
    !errorCode &&
    options?.fallbackMessageCode &&
    record?.message === options.fallbackMessageCode
  ) {
    errorCode = options.fallbackMessageCode
  }

  return isRevokedRefreshFailure({
    status,
    errorCode,
    errorDescription: record?.errorDescription,
    extraRevokedCodes: options?.extraRevokedCodes,
    allowHttp200Error: options?.allowHttp200Error,
  })
}
