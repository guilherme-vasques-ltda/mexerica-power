import { AppError } from '@/lib/errors'

const TRANSIENT_SLACK_ERROR_CODES = new Set([
  'rate_limited',
  'ratelimited',
  'too_many_requests',
  '429',
  'internal_error',
  'service_unavailable',
  'fatal_error',
  'request_timeout',
])

const TRANSIENT_NETWORK_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
])

const TRANSIENT_HTTP_STATUS_CODES = new Set([429, 500, 502, 503, 504])

const EXPLICIT_ACCESS_OR_AUTH_REFUSAL_CODES = new Set([
  'not_in_channel',
  'channel_not_found',
  'is_archived',
  'missing_scope',
  'not_authed',
  'invalid_auth',
  'account_inactive',
  'token_revoked',
  'token_expired',
  'ekm_access_denied',
  'access_denied',
  'team_access_not_granted',
  'org_login_required',
  'enterprise_is_restricted',
  'no_permission',
])

const TRANSIENT_MONGO_ERROR_CODES = new Set([
  6, 7, 89, 91, 112, 189, 9001, 10107, 11600, 11602, 13435, 13436,
])

const TRANSIENT_MONGO_ERROR_NAMES = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongoWriteConcernError',
])

const MAX_ERROR_CAUSE_DEPTH = 5
const MAX_RETRY_AFTER_MS = 15 * 60_000

function walkErrorChain<T>(
  error: unknown,
  visit: (node: Record<string, unknown>) => T | undefined,
): T | undefined {
  const seen = new Set<unknown>()
  let current: unknown = error

  for (
    let depth = 0;
    depth <= MAX_ERROR_CAUSE_DEPTH && current && typeof current === 'object';
    depth += 1
  ) {
    if (seen.has(current)) break
    seen.add(current)
    const node = current as Record<string, unknown>
    const result = visit(node)

    if (result !== undefined) return result
    current = node.cause
  }
}

function isTransientHttpStatus(value: unknown): boolean {
  return typeof value === 'number' && TRANSIENT_HTTP_STATUS_CODES.has(value)
}

export function hasHttp429Status(error: unknown): boolean {
  return (
    walkErrorChain(error, (node) => {
      if (node.httpStatus === 429) return true
      if (!(node instanceof AppError) && (node.status === 429 || node.statusCode === 429)) {
        return true
      }
    }) ?? false
  )
}

export function isExplicitSlackAccessRefusal(error: unknown): boolean {
  const code = getSlackErrorCode(error)

  return code !== null && EXPLICIT_ACCESS_OR_AUTH_REFUSAL_CODES.has(code)
}

function classifyErrorNode(node: Record<string, unknown>): boolean | null {
  const name = typeof node.name === 'string' ? node.name : ''

  if (name === 'AbortError' || name === 'TimeoutError') return true
  if (typeof node.code === 'string' && TRANSIENT_NETWORK_ERROR_CODES.has(node.code)) return true
  if (typeof node.slackError === 'string' && node.slackError.trim().length > 0) {
    return TRANSIENT_SLACK_ERROR_CODES.has(node.slackError.trim().toLowerCase())
  }
  if (typeof node.message === 'string') {
    const message = node.message.trim().toLowerCase()

    if (TRANSIENT_SLACK_ERROR_CODES.has(message)) return true
  }
  if (isTransientHttpStatus(node.httpStatus)) return true
  if (!(node instanceof AppError)) {
    if (isTransientHttpStatus(node.status) || isTransientHttpStatus(node.statusCode)) return true
  }

  return null
}

/**
 * Strict allowlist for transient Slack `chat.update` delivery failures. Explicit access,
 * channel, permission, and auth refusals always return false even under HTTP 429 so `chat.update`
 * never falls back to `response_url` on a revoked channel/token. Otherwise HTTP 429 prevails
 * over rate-limit body tokens (`too_many_requests`, `ratelimited`, etc.).
 */
export function isTransientSlackUpdateError(error: unknown): boolean {
  if (isExplicitSlackAccessRefusal(error)) return false
  if (hasHttp429Status(error)) return true

  return (
    walkErrorChain(error, (node) => {
      const verdict = classifyErrorNode(node)

      if (verdict !== null) return verdict
    }) ?? false
  )
}

export function isTransientTransactionError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const err = error as {
    hasErrorLabel?: (label: string) => boolean
    errorLabels?: unknown
    code?: unknown
  }

  return (
    err.hasErrorLabel?.('TransientTransactionError') === true ||
    (Array.isArray(err.errorLabels) && err.errorLabels.includes('TransientTransactionError')) ||
    err.code === 112
  )
}

function isTransientMongoNode(node: Record<string, unknown>): boolean {
  if (isTransientTransactionError(node)) return true
  const err = node as {
    hasErrorLabel?: (label: string) => boolean
    errorLabels?: unknown
    code?: unknown
    codeName?: unknown
    name?: unknown
  }

  if (
    err.hasErrorLabel?.('RetryableWriteError') === true ||
    (Array.isArray(err.errorLabels) && err.errorLabels.includes('RetryableWriteError'))
  ) {
    return true
  }
  if (typeof err.code === 'number' && TRANSIENT_MONGO_ERROR_CODES.has(err.code)) return true
  if (err.codeName === 'WriteConflict') return true

  return typeof err.name === 'string' && TRANSIENT_MONGO_ERROR_NAMES.has(err.name)
}

export function isTransientMongoError(error: unknown): boolean {
  const seen = new Set<unknown>()
  let current: unknown = error

  for (
    let depth = 0;
    depth <= MAX_ERROR_CAUSE_DEPTH && current && typeof current === 'object';
    depth += 1
  ) {
    if (seen.has(current)) break
    seen.add(current)
    const node = current as Record<string, unknown>

    if (isTransientMongoNode(node)) return true
    current = node.cause
  }

  return false
}

export function toReconcileDbError(message: string, error: unknown): AppError {
  return new AppError(503, 'slack_reconcile_db_error', message, undefined, { cause: error })
}

/**
 * True ONLY when Slack returned a valid parsed JSON error response (`ok: false`) carrying a
 * structured non-transient Slack error code (e.g. `channel_not_found`, `is_archived`).
 * HTTP 429 ALWAYS returns false here so publish/lookup never drops `publish_intent` on rate limits;
 * truncated/unparseable HTTP 200 responses, aborts, network errors, and 5xx also return false.
 */
export function isDefinitiveSlackApiRefusal(error: unknown): boolean {
  if (
    hasHttp429Status(error) ||
    isTransientSlackUpdateError(error) ||
    isTransientMongoError(error)
  ) {
    return false
  }

  return (
    walkErrorChain(error, (node) => {
      if (node.parseError !== undefined) return false
      if (typeof node.slackError === 'string' && node.slackError.trim().length > 0) {
        return !TRANSIENT_SLACK_ERROR_CODES.has(node.slackError.trim().toLowerCase())
      }
    }) ?? false
  )
}

export function getSlackErrorCode(error: unknown): string | null {
  return (
    walkErrorChain(error, (node) =>
      typeof node.slackError === 'string' && node.slackError.trim().length > 0
        ? node.slackError.trim().toLowerCase()
        : undefined,
    ) ?? null
  )
}

export function extractRetryAfterMs(error: unknown): number | undefined {
  return walkErrorChain(error, (node) => {
    if (
      typeof node.retryAfterMs === 'number' &&
      Number.isFinite(node.retryAfterMs) &&
      node.retryAfterMs >= 0
    ) {
      return Math.min(Math.ceil(node.retryAfterMs), MAX_RETRY_AFTER_MS)
    }
    const sec = node.retryAfterSeconds ?? node.retryAfter

    if (typeof sec === 'number' && Number.isFinite(sec) && sec >= 0) {
      return Math.min(Math.ceil(sec * 1_000), MAX_RETRY_AFTER_MS)
    }
  })
}
