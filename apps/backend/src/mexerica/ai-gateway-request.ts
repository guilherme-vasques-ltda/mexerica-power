import { randomInt } from 'node:crypto'

import { logEvent } from '@/lib/observability'

import { classifyTransientNetworkError } from './ai-gateway-retry-errors'

import type { TransientErrorClassification } from './ai-gateway-retry-errors'

export { classifyTransientNetworkError, isTransientNetworkError } from './ai-gateway-retry-errors'
export type { TransientErrorClassification, TransientErrorKind } from './ai-gateway-retry-errors'

export const PRE_STREAM_RETRY_DELAYS_MS = [150, 400] as const

export type GatewayRequestOptions = {
  metadata?: Record<string, string>
  signal?: AbortSignal
  fetch?: typeof fetch
}

export type GatewayRetryOptions = {
  delaysMs?: readonly number[]
  timeoutMs?: number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  random?: () => number
  now?: () => number
}

export type GatewayRetryRequestOptions = GatewayRequestOptions & {
  requestId?: string
  retry?: GatewayRetryOptions
  onRetry?: (attempt: number, classification: TransientErrorClassification) => void
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function timeoutError(): DOMException {
  return new DOMException('The operation timed out.', 'TimeoutError')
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

function boundedSignal(signal: AbortSignal | undefined, remainingMs: number | undefined) {
  if (remainingMs === undefined) return signal
  const timer = AbortSignal.timeout(remainingMs)

  return signal ? AbortSignal.any([signal, timer]) : timer
}

function logRetryAttempt(
  requestId: string | undefined,
  attempt: number,
  maxRetries: number,
  classification: TransientErrorClassification,
  delayMs: number,
): void {
  try {
    logEvent('warn', 'mexerica_ai.gateway_retry', {
      ...(requestId ? { request_id: requestId } : {}),
      attempt,
      max_retries: maxRetries,
      category: classification.kind,
      error_code: classification.code,
      delay_ms: delayMs,
    })
  } catch {
    // Logging is best effort.
  }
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

type RetryConfig = {
  delays: readonly number[]
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  random: () => number
  now: () => number
  deadline: number | undefined
}

function resolveRetryConfig(retry?: GatewayRetryOptions): RetryConfig {
  const now = retry?.now ?? (() => Date.now())
  const timeoutMs = retry?.timeoutMs

  return {
    delays: retry?.delaysMs ?? PRE_STREAM_RETRY_DELAYS_MS,
    sleep: retry?.sleep ?? abortableSleep,
    random: retry?.random ?? cryptoUnitRandom,
    now,
    deadline: timeoutMs !== undefined && timeoutMs > 0 ? now() + timeoutMs : undefined,
  }
}

type RetryDecision = {
  match: TransientErrorClassification
  maxRetries: number
  delayMs: number
  remaining: number | undefined
}

function nextRetryDecision(
  error: unknown,
  attempt: number,
  sawAmbiguous: boolean,
  config: RetryConfig,
  signal?: AbortSignal,
): RetryDecision | null {
  if (signal?.aborted) return null
  const match = classifyTransientNetworkError(error)

  if (!match) return null
  const ambiguous = sawAmbiguous || match.kind === 'ambiguous_socket'
  const maxRetries = ambiguous ? Math.min(1, config.delays.length) : config.delays.length
  const baseDelay = attempt < maxRetries ? config.delays[attempt] : undefined

  if (baseDelay === undefined) return null
  const delayMs = backoffDelayMs(baseDelay, config.random)
  const remaining = config.deadline === undefined ? undefined : config.deadline - config.now()

  if (remaining !== undefined && delayMs >= remaining) return null

  return { match, maxRetries, delayMs, remaining }
}

/**
 * Sends one gateway POST with bounded pre-stream retries: up to 2 retries for guaranteed
 * pre-connect drops, at most 1 retry for ambiguous socket drops, and zero retries otherwise.
 */
export async function gatewayRequestWithRetry(
  url: string,
  token: string,
  body: string,
  options: GatewayRetryRequestOptions = {},
): Promise<Response> {
  const config = resolveRetryConfig(options.retry)
  const signal = options.signal
  let sawAmbiguous = false

  if (signal?.aborted) throw abortError()

  for (let attempt = 0; ; attempt++) {
    const remaining = config.deadline === undefined ? undefined : config.deadline - config.now()

    if (remaining !== undefined && remaining <= 0) throw timeoutError()
    try {
      return await gatewayRequest(url, token, body, {
        ...options,
        signal: boundedSignal(signal, remaining),
      })
    } catch (error: unknown) {
      const decision = nextRetryDecision(error, attempt, sawAmbiguous, config, signal)

      if (!decision) throw error
      if (decision.match.kind === 'ambiguous_socket') sawAmbiguous = true
      logRetryAttempt(
        options.requestId,
        attempt + 1,
        decision.maxRetries,
        decision.match,
        decision.delayMs,
      )
      await config.sleep(decision.delayMs, boundedSignal(signal, decision.remaining))
      if (signal?.aborted) throw abortError()
      options.onRetry?.(attempt + 1, decision.match)
    }
  }
}
