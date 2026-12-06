import { AppError } from '@/lib/errors'

/** The few socket calls the server needs from a provider's live socket; a real WebSocket in production. */
export type ProviderSocket = {
  send: (data: string) => void
  close: () => void
  addEventListener: (type: string, listener: (event: { data?: unknown }) => void) => void
}

export type OpenProviderSocket = (url: string, headers: Record<string, string>) => ProviderSocket

/** Opens a socket whose frames, text or binary, arrive as text or an ArrayBuffer. */
export const openProviderSocket: OpenProviderSocket = (url, headers) => {
  const socket = new WebSocket(url, { headers } as unknown as string[])

  socket.binaryType = 'arraybuffer'

  return socket
}

/** Where a provider's live socket opens, with the person's key in a header and never in the URL. */
export type LiveTarget = { url: string; headers: Record<string, string> }

/** GPT-Live: the session's model and settings go in its first message, so the URL has no query. */
export const openaiLiveTarget = (key: string): LiveTarget => ({
  url: 'wss://api.openai.com/v1/live/sessions',
  headers: { Authorization: `Bearer ${key}` },
})

/**
 * Gemini Live: the key only in the `x-goog-api-key` header. The documented `key` query parameter
 * is never used, not even to retry: a URL ends up in proxy and error logs.
 */
export const googleLiveTarget = (key: string): LiveTarget => ({
  url: 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
  headers: { 'x-goog-api-key': key },
})

/** A socket frame as text: Gemini sends its JSON in binary frames, GPT-Live in text ones. */
export function socketText(data: unknown): string | undefined {
  if (typeof data === 'string') return data
  if (data instanceof ArrayBuffer || data instanceof Uint8Array)
    return new TextDecoder().decode(data)

  return undefined
}

const CONNECT_TIMEOUT_MS = 15_000

export const providerFailed = () =>
  new AppError(502, 'voice_provider_unreachable', 'The voice provider could not be reached')

const doubted = new WeakSet<object>()

/** A failure that may come from a key the provider no longer takes, but did not say so over HTTP. */
function doubtedFailure(): AppError {
  const error = providerFailed()

  doubted.add(error)

  return error
}

/**
 * Whether a socket failure left the key in doubt. The saved key is never marked from it alone:
 * the caller asks the provider over HTTP and marks the key only on a 401 there.
 */
export const keyInDoubt = (error: unknown) =>
  typeof error === 'object' && error !== null && doubted.has(error)

/**
 * Settles a socket failure: when it left the key in doubt, `check` asks the provider over HTTP
 * (and marks the key on a 401 there) before the failure goes on. Its own refusal wins, so a key
 * that lost live voice answers with that and not with a bare socket failure.
 */
export async function settleKeyDoubt(
  error: unknown,
  check: () => Promise<unknown>,
): Promise<never> {
  if (keyInDoubt(error)) await check()
  throw error
}

/**
 * GPT-Live's `error` event as one of ours, from its code, type and the setting it names; its text
 * may echo the key, so it is never read.
 */
export function providerSocketError(event: { error?: unknown }): AppError {
  const error = (typeof event.error === 'object' && event.error ? event.error : {}) as {
    code?: unknown
    type?: unknown
    param?: unknown
  }
  const code = typeof error.code === 'string' ? error.code : ''
  const param = typeof error.param === 'string' ? error.param : ''

  if (code === 'invalid_api_key' || error.type === 'invalid_request_error_auth') {
    return doubtedFailure()
  }
  if (code === 'rate_limit_exceeded' || code === 'insufficient_quota') {
    return new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (/(?:^|\.)voice$/u.test(param)) {
    return new AppError(422, 'voice_voice_unavailable', 'This voice is not available')
  }
  if (code === 'model_not_found' || /(?:^|\.)model$/u.test(param)) {
    return new AppError(
      422,
      'voice_model_unavailable',
      'This model is not available for live calls',
    )
  }

  return providerFailed()
}

/**
 * Opens the provider's live socket with the person's key and waits until it is open.
 * The handshake hides the provider's HTTP answer: an error, a close, a timeout or a throw before
 * `open` may be a key it refused (401), a model it does not give (403) or the network, so it leaves
 * the key in doubt.
 */
export function connectProviderSocket(
  open: OpenProviderSocket,
  target: LiveTarget,
  timeoutMs = CONNECT_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<ProviderSocket> {
  return new Promise((resolve, reject) => {
    let socket: ProviderSocket | undefined
    let settled = false
    const fail = (error: AppError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancelled)
      try {
        socket?.close()
      } catch {
        // already closed
      }
      reject(error)
    }
    // The person gave up: a plain failure, so the key is never checked for it.
    const cancelled = () => fail(providerFailed())
    const timer = setTimeout(() => fail(doubtedFailure()), timeoutMs)

    if (signal?.aborted) {
      cancelled()

      return
    }
    signal?.addEventListener('abort', cancelled, { once: true })

    try {
      socket = open(target.url, target.headers)
    } catch {
      fail(doubtedFailure())

      return
    }
    const opened = socket

    opened.addEventListener('open', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancelled)
      resolve(opened)
    })
    opened.addEventListener('error', () => fail(doubtedFailure()))
    opened.addEventListener('close', () => fail(doubtedFailure()))
  })
}
