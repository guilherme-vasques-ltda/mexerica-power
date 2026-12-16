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

const NON_TRANSIENT_MESSAGES = [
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
  ['tls handshake', 'TLS_HANDSHAKE'],
  ['ssl handshake', 'TLS_HANDSHAKE'],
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

function errorChain(error: unknown): ErrorLike[] {
  const chain: ErrorLike[] = []
  let current: unknown = error

  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const entry = current as ErrorLike

    chain.push(entry)
    current = entry.cause
  }

  return chain
}

function isNonTransientLink(entry: ErrorLike): boolean {
  if (
    entry instanceof RangeError ||
    entry instanceof SyntaxError ||
    entry instanceof ReferenceError
  ) {
    return true
  }
  if (entry.name === 'AbortError' || entry.name === 'TimeoutError') return true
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

/**
 * Classifies a pre-stream error into pre-connect (guaranteed unsent), ambiguous socket drop, or
 * non-retryable. Decides from the innermost explicit error code before inspecting any message.
 */
export function classifyTransientNetworkError(error: unknown): TransientErrorClassification | null {
  const chain = errorChain(error)

  if (chain.length === 0 || chain.some(isNonTransientLink)) return null
  const reversed = [...chain].reverse()
  const coded = reversed.find((entry) => typeof entry.code === 'string' && entry.code.length > 0)

  if (coded) return classifyCode(coded.code as string)
  const leaf = reversed[0]

  return typeof leaf?.message === 'string' ? classifyMessage(leaf.message) : null
}

/** True only for transient pre-stream connection, socket, or TLS handshake drops. */
export function isTransientNetworkError(error: unknown): boolean {
  return classifyTransientNetworkError(error) !== null
}
