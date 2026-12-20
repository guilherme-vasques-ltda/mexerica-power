import { pinnedFetch, resolvePublicTarget } from '@/lib/net/safe-outbound'

import { evaluateDomainPolicy } from './domain-policy'
import { readStreamWithLimit } from './stream-limit'

import type { DomainCheckResult, DomainPolicy } from './domain-policy'
import type {
  SafeFetchDeps,
  SafeFetchFailureCode,
  SafeFetchInit,
  SafeFetchResult,
} from './policy-types'

export { domainMatchesRule, evaluateDomainPolicy, normalizeDomain } from './domain-policy'
export type { DomainCheckResult, DomainPolicy }
export type {
  ResolveTargetFn,
  SafeFetchDeps,
  SafeFetchFailureCode,
  SafeFetchFn,
  SafeFetchInit,
  SafeFetchResult,
} from './policy-types'

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const SENSITIVE_HEADERS = [
  'authorization',
  'cookie',
  'x-subscription-token',
  'x-api-key',
  'proxy-authorization',
]
const DEFAULT_MAX_REDIRECTS = 5

type HopState = {
  url: URL
  method: 'GET' | 'POST'
  headers: Headers
  body: string | undefined
}

function stripCrossOriginHeaders(headers: Headers): Headers {
  const next = new Headers(headers)

  for (const name of SENSITIVE_HEADERS) next.delete(name)

  return next
}

function hasSensitiveHeaders(headers: Headers): boolean {
  return SENSITIVE_HEADERS.some((name) => headers.has(name))
}

function classifyNetworkError(error: unknown, sentNetworkRequest: boolean): SafeFetchResult {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return { ok: false, code: 'websearch_timeout', reason: 'Request timed out', sentNetworkRequest }
  }
  const message = error instanceof Error ? error.message : String(error)

  if (error instanceof Error && error.name === 'OutboundBlockedError') {
    return { ok: false, code: 'websearch_ssrf_blocked', reason: message, sentNetworkRequest: false }
  }

  return { ok: false, code: 'websearch_network_error', reason: message, sentNetworkRequest }
}

function nextRedirectState(
  response: Response,
  state: HopState,
  policy: DomainPolicy,
  enforceAllowlist: boolean,
  blockCrossOriginRedirects: boolean,
): ({ ok: true } & HopState) | { ok: false; code: SafeFetchFailureCode; reason: string } {
  const location = response.headers.get('location')

  if (!location) {
    return {
      ok: false,
      code: 'websearch_redirect_invalid',
      reason: `Redirect ${String(response.status)} missing Location header`,
    }
  }
  let nextRaw: string

  try {
    nextRaw = new URL(location, state.url).toString()
  } catch {
    return {
      ok: false,
      code: 'websearch_redirect_invalid',
      reason: 'Redirect target is not a valid URL',
    }
  }

  const nextCheck: DomainCheckResult = evaluateDomainPolicy(nextRaw, policy, { enforceAllowlist })

  if (!nextCheck.ok) return nextCheck
  const crossOrigin = nextCheck.url.origin !== state.url.origin
  const dropBody =
    response.status === 303 ||
    ((response.status === 301 || response.status === 302) && state.method === 'POST')
  const nextBody = dropBody ? undefined : state.body

  // Never forward credentials or request bodies across origins (e.g. 307/308 POST redirects).
  if (
    crossOrigin &&
    (blockCrossOriginRedirects || hasSensitiveHeaders(state.headers) || nextBody !== undefined)
  ) {
    return {
      ok: false,
      code: 'websearch_redirect_blocked',
      reason: 'Cross-origin redirect refused for credentialed or body-bearing request',
    }
  }

  return {
    ok: true,
    url: nextCheck.url,
    method: dropBody ? 'GET' : state.method,
    headers: crossOrigin ? stripCrossOriginHeaders(state.headers) : state.headers,
    body: nextBody,
  }
}

async function resolveRedirectHop(opts: {
  response: Response
  hop: number
  maxRedirects: number
  state: HopState
  policy: DomainPolicy
  enforceAllowlist: boolean
  blockCrossOriginRedirects: boolean
  sentNetworkRequest: boolean
}): Promise<({ ok: true } & HopState) | Extract<SafeFetchResult, { ok: false }>> {
  await opts.response.body?.cancel().catch(() => {
    /* Ignore cancel errors on redirect body. */
  })
  if (opts.maxRedirects === 0) {
    return {
      ok: false,
      code: 'websearch_redirect_blocked',
      reason: 'Redirects are disabled for this request',
      status: opts.response.status,
      sentNetworkRequest: opts.sentNetworkRequest,
    }
  }
  if (opts.hop === opts.maxRedirects) {
    return {
      ok: false,
      code: 'websearch_too_many_redirects',
      reason: `Exceeded max redirects (${String(opts.maxRedirects)})`,
      status: opts.response.status,
      sentNetworkRequest: opts.sentNetworkRequest,
    }
  }
  const hopState = nextRedirectState(
    opts.response,
    opts.state,
    opts.policy,
    opts.enforceAllowlist,
    opts.blockCrossOriginRedirects,
  )

  if (!hopState.ok) {
    return {
      ...hopState,
      status: opts.response.status,
      sentNetworkRequest: opts.sentNetworkRequest,
    }
  }

  return hopState
}

function fetchOptions(init: SafeFetchInit) {
  return {
    maxRedirects: init.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    enforceAllowlist: init.enforceAllowlist ?? true,
    blockCrossOriginRedirects: init.blockCrossOriginRedirects ?? false,
    overflowBehavior: init.overflowBehavior ?? ('truncate' as const),
  }
}

/**
 * Executes an outbound HTTP request over `pinnedFetch`, revalidating SSRF and domain policies
 * on every manual redirect hop, refusing cross-origin redirects for credentialed/body-bearing
 * requests, and capping streamed payload size.
 */
export async function safeWebFetch(
  rawUrl: string,
  init: SafeFetchInit,
  deps: SafeFetchDeps = {},
): Promise<SafeFetchResult> {
  const fetchFn = deps.fetchFn ?? pinnedFetch
  const resolveTarget = deps.resolveTarget ?? resolvePublicTarget
  const { maxRedirects, enforceAllowlist, blockCrossOriginRedirects, overflowBehavior } =
    fetchOptions(init)
  const initialCheck = evaluateDomainPolicy(rawUrl, init.policy, { enforceAllowlist })

  if (!initialCheck.ok) return { ...initialCheck, sentNetworkRequest: false }

  let state: HopState = {
    url: initialCheck.url,
    method: init.method ?? 'GET',
    headers: new Headers(init.headers),
    body: init.body,
  }
  let sentNetworkRequest = false
  const signal = AbortSignal.timeout(init.timeoutMs)

  for (let hop = 0; hop <= maxRedirects; hop++) {
    try {
      await resolveTarget(state.url.toString())
      sentNetworkRequest = true
      const response = await fetchFn(state.url.toString(), {
        method: state.method,
        headers: state.headers,
        body: state.body,
        signal,
      })

      if (REDIRECT_STATUSES.has(response.status)) {
        const next = await resolveRedirectHop({
          response,
          hop,
          maxRedirects,
          state,
          policy: init.policy,
          enforceAllowlist,
          blockCrossOriginRedirects,
          sentNetworkRequest,
        })

        if (!next.ok) return next
        state = { url: next.url, method: next.method, headers: next.headers, body: next.body }
        continue
      }

      const streamed = await readStreamWithLimit(response, init.maxResponseBytes, overflowBehavior)

      if (!streamed.ok) {
        return {
          ok: false,
          code: 'websearch_response_too_large',
          reason: `Response exceeded ${String(init.maxResponseBytes)} bytes`,
          status: response.status,
          sentNetworkRequest,
        }
      }

      return {
        ok: true,
        status: response.status,
        url: rawUrl,
        finalUrl: state.url.toString(),
        contentType: response.headers.get('content-type') ?? '',
        body: streamed.text,
        truncated: streamed.truncated,
      }
    } catch (error) {
      return classifyNetworkError(error, sentNetworkRequest)
    }
  }

  return {
    ok: false,
    code: 'websearch_too_many_redirects',
    reason: `Exceeded max redirects (${String(maxRedirects)})`,
    sentNetworkRequest,
  }
}
