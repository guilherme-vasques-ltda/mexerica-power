import { blockedUrlReason } from '@/lib/net/safe-outbound'

export type DomainPolicy = {
  blockedDomains: readonly string[]
  allowedDomains: readonly string[]
}

export type DomainCheckResult =
  | { ok: true; url: URL; domain: string }
  | {
      ok: false
      code: 'websearch_ssrf_blocked' | 'websearch_domain_blocked' | 'websearch_domain_not_allowed'
      reason: string
    }

/** Normalizes a host or rule for domain matching (lowercase, no brackets, dots, or www prefix). */
export function normalizeDomain(input: string): string {
  let host = input.trim().toLowerCase()

  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (host.startsWith('*.')) host = host.slice(2)
  while (host.startsWith('.')) host = host.slice(1)
  while (host.endsWith('.')) host = host.slice(0, -1)
  if (host.startsWith('www.')) host = host.slice(4)

  return host
}

/** Matches exact domain or any subdomain under `rule`. */
export function domainMatchesRule(host: string, rule: string): boolean {
  const normalizedHost = normalizeDomain(host)
  const normalizedRule = normalizeDomain(rule)

  if (!normalizedHost || !normalizedRule) return false

  return normalizedHost === normalizedRule || normalizedHost.endsWith(`.${normalizedRule}`)
}

/** Validates URL safety (SSRF/scheme/credentials) and domain blocklist/allowlist policy. */
export function evaluateDomainPolicy(
  rawUrl: string,
  policy: DomainPolicy,
  options: { enforceAllowlist?: boolean } = {},
): DomainCheckResult {
  const ssrfReason = blockedUrlReason(rawUrl)

  if (ssrfReason) {
    return { ok: false, code: 'websearch_ssrf_blocked', reason: ssrfReason }
  }

  const parsed = new URL(rawUrl)
  const domain = normalizeDomain(parsed.hostname)

  if (policy.blockedDomains.some((rule) => domainMatchesRule(domain, rule))) {
    return {
      ok: false,
      code: 'websearch_domain_blocked',
      reason: `Domain "${domain}" is blocked by policy`,
    }
  }

  const enforceAllowlist = options.enforceAllowlist ?? true

  if (enforceAllowlist && policy.allowedDomains.length > 0) {
    const allowed = policy.allowedDomains.some((rule) => domainMatchesRule(domain, rule))

    if (!allowed) {
      return {
        ok: false,
        code: 'websearch_domain_not_allowed',
        reason: `Domain "${domain}" is not in allowed domains`,
      }
    }
  }

  return { ok: true, url: parsed, domain }
}
