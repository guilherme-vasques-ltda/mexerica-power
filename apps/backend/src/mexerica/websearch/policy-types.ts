import type { DomainPolicy } from './domain-policy'
import type { pinnedFetch, resolvePublicTarget } from '@/lib/net/safe-outbound'

export type SafeFetchFn = typeof pinnedFetch
export type ResolveTargetFn = typeof resolvePublicTarget

export type SafeFetchDeps = {
  fetchFn?: SafeFetchFn
  resolveTarget?: ResolveTargetFn
}

export type SafeFetchInit = {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  timeoutMs: number
  maxResponseBytes: number
  maxRedirects?: number
  blockCrossOriginRedirects?: boolean
  policy: DomainPolicy
  enforceAllowlist?: boolean
  overflowBehavior?: 'truncate' | 'abort'
}

export type SafeFetchFailureCode =
  | 'websearch_ssrf_blocked'
  | 'websearch_domain_blocked'
  | 'websearch_domain_not_allowed'
  | 'websearch_too_many_redirects'
  | 'websearch_redirect_blocked'
  | 'websearch_redirect_invalid'
  | 'websearch_response_too_large'
  | 'websearch_timeout'
  | 'websearch_network_error'

export type SafeFetchResult =
  | {
      ok: true
      status: number
      url: string
      finalUrl: string
      contentType: string
      body: string
      truncated: boolean
    }
  | {
      ok: false
      code: SafeFetchFailureCode
      reason: string
      status?: number
      sentNetworkRequest: boolean
    }
