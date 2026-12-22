// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { config } from '@/config'
import { mcpResourceUrl } from '@/lib/oauth/metadata'

import type { Context } from 'hono'

export { escapeHtml } from '@/lib/html'
export { isAllowedRedirectUri, isLoopbackHost } from '@/lib/oauth/redirect-uri'

export const ACCESS_TOKEN_TTL_SEC = 60 * 60
export const CONSENT_TOKEN_TTL_SEC = 60 * 5

// The consent page grants authorization — never allow it to be framed
// (clickjacking) or cached.
//
// `form-action` governs BOTH the POST to /oauth/authorize and the redirect
// that follows it (the initiating document's policy applies to the whole
// form submission), so it must allow the client's registered return origin
// in addition to our own. That origin comes only from validation, which
// exact-matched the requested redirect_uri against the client's registered
// URIs — never from the raw request. Callers pass the validated redirect.
// When there is no validated return yet, nothing beyond 'self' is granted.
export function consentPageHeaders(c: Context, validatedRedirectUri?: string): void {
  c.header('X-Frame-Options', 'DENY')
  const sources = ["'self'"]

  if (validatedRedirectUri) {
    try {
      const { origin } = new URL(validatedRedirectUri)

      if (origin !== 'null' && !sources.includes(origin)) sources.push(origin)
    } catch {
      // No usable return origin: the form may only post to ourselves.
    }
  }
  c.header(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action ${sources.join(' ')}; base-uri 'none'; frame-ancestors 'none'`,
  )
  c.header('Cache-Control', 'no-store')
}

export function baseUrl(): string {
  return config.auth.publicBaseUrl
}
export function resourceUrl(): string {
  return mcpResourceUrl(baseUrl())
}
