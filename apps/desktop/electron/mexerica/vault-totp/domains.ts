// The sites where a login's one-time code may be entered (MEP-804). A login has no site of its
// own, so the person names them when setting the code up: 1 to 10 exact https origins, kept on
// this device only. A page matches only by its whole origin; no www, suffix or subdomain.
import { siteOrigin } from '../vault-entries/site.ts'

export const MAX_ALLOWED_DOMAINS = 10

export type DomainsChecked =
  | { ok: true; origins: string[] }
  | { ok: false; code: 'count' }
  | { ok: false; code: 'invalid_origin'; index: number }

// The whole input: https://, a host without user info or wildcard, an optional port and at most
// a bare slash. site.ts then canonicalises the host (IDNA, case) and the port.
const EXACT = /^https:\/\/[\p{L}\p{N}\p{M}.-]+(?::\d{1,5})?\/?$/u
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/u

function exactOrigin(input: unknown): string | null {
  if (typeof input !== 'string' || !EXACT.test(input)) return null
  const origin = siteOrigin(input)

  if (!origin) return null
  const { hostname } = new URL(origin)

  if (IPV4.test(hostname) || !hostname.includes('.')) return null
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) return null

  return origin
}

/** The person's list as canonical origins, or why it cannot be kept. */
export function checkAllowedDomains(input: unknown): DomainsChecked {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ALLOWED_DOMAINS)
    return { ok: false, code: 'count' }
  const origins: string[] = []

  for (const [index, item] of (input as unknown[]).entries()) {
    const origin = exactOrigin(item)

    if (!origin) return { ok: false, code: 'invalid_origin', index }
    if (!origins.includes(origin)) origins.push(origin)
  }

  return { ok: true, origins }
}

/** Whether `url`, a page's final address, is https and of one of `origins` exactly. */
export function originAllowed(url: string, origins: readonly string[]): boolean {
  const parsed = URL.parse(url)

  return parsed?.protocol === 'https:' && origins.includes(parsed.origin)
}
