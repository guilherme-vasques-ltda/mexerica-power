export type TransientErrorKind = 'pre_connect' | 'ambiguous_socket'
export type TransientErrorClassification = { kind: TransientErrorKind; code: string }

const PRE_CONNECT_CODES = new Set([
  'ECONNREFUSED',
  'ConnectionRefused',
  'FailedToOpenSocket',
  'FailedToConnect',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ERR_TLS_HANDSHAKE_TIMEOUT',
])

const AMBIGUOUS_SOCKET_CODES = new Set([
  'ECONNRESET',
  'ConnectionClosed',
  'EPIPE',
  'ECONNABORTED',
  'ENETRESET',
  'SocketClosed',
  'ERR_SOCKET_CLOSED',
  'UND_ERR_SOCKET',
  'UND_ERR_CLOSED',
  'UND_ERR_DESTROYED',
])

const NON_TRANSIENT_CODES = new Set([
  'UND_ERR_HEADERS_TIMEOUT',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ENOTFOUND',
  'EPROTO',
  'UnexpectedRedirect',
  'ERR_FR_TOO_MANY_REDIRECTS',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'CERT_UNTRUSTED',
  'CERT_SIGNATURE_FAILURE',
  'ERR_TLS_REQUIRED_SERVER_NAME',
])

const NON_TRANSIENT_CODE_PREFIXES = ['ERR_INVALID_', 'ERR_TLS_CERT_'] as const

const NON_TRANSIENT_NAMES = new Set(['AbortError', 'TimeoutError', 'HeadersTimeoutError'])

const NON_TRANSIENT_MESSAGES = [
  'und_err_headers_timeout',
  'headers timeout',
  'esockettimedout',
  'etimedout',
  'enotfound',
  'eproto',
  'unexpectedredirect',
  'redirect',
  'invalid url',
  'the operation was aborted',
  'signal is aborted',
  'request was aborted',
  'certificate',
  'self-signed',
  'self signed',
] as const

const PRE_CONNECT_MESSAGES: readonly (readonly [string, string])[] = [
  ['econnrefused', 'ECONNREFUSED'],
  ['connection refused', 'ECONNREFUSED'],
  ['unable to connect', 'ECONNREFUSED'],
  ['eai_again', 'EAI_AGAIN'],
  ['ehostunreach', 'EHOSTUNREACH'],
  ['enetunreach', 'ENETUNREACH'],
  ['before secure tls connection was established', 'TLS_HANDSHAKE'],
  ['tls handshake timeout', 'TLS_HANDSHAKE'],
  ['ssl handshake timeout', 'TLS_HANDSHAKE'],
]

const AMBIGUOUS_SOCKET_MESSAGES: readonly (readonly [string, string])[] = [
  ['econnreset', 'ECONNRESET'],
  ['epipe', 'EPIPE'],
  ['econnaborted', 'ECONNABORTED'],
  ['enetreset', 'ENETRESET'],
  ['socket hang up', 'SOCKET_HANG_UP'],
  ['other side closed', 'OTHER_SIDE_CLOSED'],
  ['socket connection was closed', 'SOCKET_CLOSED'],
  ['socket closed', 'SOCKET_CLOSED'],
  ['connection reset', 'ECONNRESET'],
  ['connection closed', 'CONNECTION_CLOSED'],
  ['connection terminated', 'CONNECTION_CLOSED'],
  ['connection dropped', 'CONNECTION_CLOSED'],
  ['failed to fetch', 'FETCH_FAILED'],
  ['fetch failed', 'FETCH_FAILED'],
  ['network error', 'NETWORK_ERROR'],
]

type ErrorLike = {
  name?: unknown
  code?: unknown
  message?: unknown
  cause?: unknown
}

const MAX_CAUSE_DEPTH = 32

function errorChain(error: unknown): ErrorLike[] | null {
  if (!error || typeof error !== 'object') return null
  const chain: ErrorLike[] = []
  const visited = new Set<object>()
  let current: unknown = error

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (typeof current === 'string') {
      if (current.length > 0) chain.push({ message: current })

      return chain
    }
    if (!current || typeof current !== 'object') return chain
    if (visited.has(current)) return null
    visited.add(current)
    const entry = current as ErrorLike

    chain.push(entry)
    current = entry.cause
  }

  // Fail closed when the cause chain is deeper than MAX_CAUSE_DEPTH.
  return current === undefined || current === null ? chain : null
}

function isNonTransientLink(entry: ErrorLike): boolean {
  if (
    entry instanceof RangeError ||
    entry instanceof SyntaxError ||
    entry instanceof ReferenceError
  ) {
    return true
  }
  if (typeof entry.name === 'string' && NON_TRANSIENT_NAMES.has(entry.name)) return true
  if (typeof entry.code === 'string') {
    const code = entry.code

    if (NON_TRANSIENT_CODES.has(code)) return true
    if (NON_TRANSIENT_CODE_PREFIXES.some((prefix) => code.startsWith(prefix))) return true
  }
  if (typeof entry.message === 'string') {
    const lower = entry.message.toLowerCase()

    if (NON_TRANSIENT_MESSAGES.some((snippet) => lower.includes(snippet))) return true
  }

  return false
}

function classifyCode(code: string): TransientErrorClassification | null {
  if (PRE_CONNECT_CODES.has(code)) return { kind: 'pre_connect', code }
  if (AMBIGUOUS_SOCKET_CODES.has(code)) return { kind: 'ambiguous_socket', code }

  return null
}

function classifyMessage(message: string): TransientErrorClassification | null {
  const lower = message.toLowerCase()
  const pre = PRE_CONNECT_MESSAGES.find(([snippet]) => lower.includes(snippet))

  if (pre) return { kind: 'pre_connect', code: pre[1] }
  const ambiguous = AMBIGUOUS_SOCKET_MESSAGES.find(([snippet]) => lower.includes(snippet))

  return ambiguous ? { kind: 'ambiguous_socket', code: ambiguous[1] } : null
}

function classifyLink(entry: ErrorLike): TransientErrorClassification | null {
  if (typeof entry.code === 'string' && entry.code.length > 0) return classifyCode(entry.code)
  if (typeof entry.message === 'string' && entry.message.length > 0) {
    return classifyMessage(entry.message)
  }

  return null
}

/**
 * Classifies a pre-stream error into pre-connect (guaranteed unsent), ambiguous socket drop, or
 * non-retryable. Any prohibited error anywhere in the cause chain stops immediately, and inner
 * causes take precedence over outer wrappers.
 */
export function classifyTransientNetworkError(error: unknown): TransientErrorClassification | null {
  const chain = errorChain(error)

  if (!chain || chain.length === 0 || chain.some(isNonTransientLink)) return null
  const reversed = [...chain].reverse()

  for (const entry of reversed) {
    const hasCode = typeof entry.code === 'string' && entry.code.length > 0
    const hasMessage = typeof entry.message === 'string' && entry.message.length > 0

    if (hasCode || hasMessage) return classifyLink(entry)
  }

  return null
}

/** True only for transient pre-stream connection, socket, or TLS handshake drops. */
export function isTransientNetworkError(error: unknown): boolean {
  return classifyTransientNetworkError(error) !== null
}
