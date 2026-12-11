// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { config } from '@/config'
import { mcpResourceUrl } from '@/lib/oauth/metadata'

import type { Context } from 'hono'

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

export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

// Registered redirect targets must be HTTPS, or loopback HTTP for native MCP
// clients — anything else (malformed, custom schemes) is rejected up front so
// it can never become a redirect target after consent.
export function isAllowedRedirectUri(value: string): boolean {
  try {
    const url = new URL(value)

    return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname))
  } catch {
    return false
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
