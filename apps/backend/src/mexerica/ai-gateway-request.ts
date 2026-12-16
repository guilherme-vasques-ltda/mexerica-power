import { randomInt } from 'node:crypto'

export const PRE_STREAM_RETRY_DELAYS_MS = [150, 400] as const

export type GatewayRequestOptions = {
  metadata?: Record<string, string>
  signal?: AbortSignal
  fetch?: typeof fetch
}

export type GatewayRetryOptions = {
  delaysMs?: readonly number[]
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  random?: () => number
}

const TRANSIENT_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENETRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPROTO',
  'ConnectionClosed',
  'ConnectionRefused',
  'FailedToOpenSocket',
  'FailedToConnect',
  'SocketClosed',
  'ERR_SOCKET_CLOSED',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ERR_TLS_HANDSHAKE_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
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

const TRANSIENT_MESSAGES = [
  'econnreset',
  'econnrefused',
  'econnaborted',
  'etimedout',
  'epipe',
  'ehostunreach',
  'enetunreach',
  'enetreset',
  'eai_again',
  'enotfound',
  'eproto',
  'socket connection was closed',
  'socket closed',
  'socket hang up',
  'connection reset',
  'connection refused',
  'connection closed',
  'connection terminated',
  'connection dropped',
  'unable to connect',
  'tls handshake',
  'ssl handshake',
  'before secure tls connection was established',
  'network error',
  'failed to fetch',
  'fetch failed',
  'other side closed',
] as const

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

function isTransientLink(entry: ErrorLike): boolean {
  if (typeof entry.code === 'string' && TRANSIENT_NETWORK_CODES.has(entry.code)) return true
  if (typeof entry.message === 'string') {
    const lower = entry.message.toLowerCase()

    if (TRANSIENT_MESSAGES.some((snippet) => lower.includes(snippet))) return true
  }

  return false
}

/** True only for transient pre-stream connection, socket, DNS or TLS handshake drops. */
export function isTransientNetworkError(error: unknown): boolean {
  const chain = errorChain(error)

  if (chain.length === 0 || chain.some(isNonTransientLink)) return false

  return chain.some(isTransientLink)
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function cryptoUnitRandom(): number {
  return randomInt(0, 1_000) / 1_000
}

function backoffDelayMs(baseMs: number, random: () => number): number {
  if (baseMs <= 0) return 0
  const factor = Math.min(Math.max(random(), 0), 1)

  return Math.round(baseMs * (0.8 + factor * 0.4))
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  if (signal?.aborted) return Promise.reject(abortError())

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * One POST to the Cloudflare AI Gateway, the only way this server sends it a request: the body is
 * neither logged nor cached by the gateway, and a redirect fails the request, so the token and
 * the body never go past the validated gateway address.
 */
export function gatewayRequest(
  url: string,
  token: string,
  body: string,
  options: GatewayRequestOptions = {},
): Promise<Response> {
  return (options.fetch ?? fetch)(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-aig-authorization': `Bearer ${token}`,
      ...(options.metadata ? { 'cf-aig-metadata': JSON.stringify(options.metadata) } : {}),
      'cf-aig-collect-log-payload': 'false',
      'cf-aig-skip-cache': 'true',
    },
    redirect: 'error',
    body,
    signal: options.signal,
  })
}

function resolveRetryConfig(retry?: GatewayRetryOptions) {
  return {
    delays: retry?.delaysMs ?? PRE_STREAM_RETRY_DELAYS_MS,
    sleep: retry?.sleep ?? abortableSleep,
    random: retry?.random ?? cryptoUnitRandom,
  }
}

/**
 * Sends one gateway POST with bounded retries only when a transient network or TLS failure occurs
 * before any HTTP response is received and the caller has not aborted.
 */
export async function gatewayRequestWithRetry(
  url: string,
  token: string,
  body: string,
  options: GatewayRequestOptions & { retry?: GatewayRetryOptions } = {},
): Promise<Response> {
  const { delays, sleep, random } = resolveRetryConfig(options.retry)
  const signal = options.signal

  if (signal?.aborted) throw abortError()

  for (let attempt = 0; ; attempt++) {
    try {
      return await gatewayRequest(url, token, body, options)
    } catch (error: unknown) {
      const baseDelay = delays[attempt]

      if (baseDelay === undefined || signal?.aborted || !isTransientNetworkError(error)) {
        throw error
      }
      await sleep(backoffDelayMs(baseDelay, random), signal)
      if (signal?.aborted) throw abortError()
    }
  }
}
