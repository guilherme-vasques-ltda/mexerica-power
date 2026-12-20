import type { SearchRange, SocialPlatform } from './schema'

const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])
const EXACT_VAR_RE = /^\$\{(\w+)\}$/
const PLACEHOLDER_RE = /\$\{(\w+)\}|\$(\w+)/g

const PLATFORM_DOMAINS: Record<SocialPlatform, string> = {
  x: 'x.com',
  reddit: 'reddit.com',
  hn: 'news.ycombinator.com',
}

export type TemplateVars = Record<string, string | number | undefined>

export type BuildTemplateVarsInput = {
  query?: string
  count?: number
  days?: number
  url?: string
  apiKey?: string
  platform?: SocialPlatform
  ranges?: Partial<Record<SearchRange, string>>
  nowMs?: number
}

function selectRangeKey(days: number): SearchRange {
  if (days <= 1) return 'day'
  if (days <= 7) return 'week'
  if (days <= 31) return 'month'

  return 'year'
}

/** Builds template substitution variables for search, fetch, and social recipes. */
export function buildTemplateVars(input: BuildTemplateVarsInput): TemplateVars {
  const nowMs = input.nowMs ?? Date.now()
  const days = input.days ?? 7
  const sinceDate = new Date(nowMs - days * 86_400_000)
  const todayDate = new Date(nowMs)
  const rangeKey = selectRangeKey(days)

  return {
    query: input.query ?? '',
    count: input.count ?? 5,
    days,
    url: input.url ?? '',
    apiKey: input.apiKey ?? '',
    platformDomain: input.platform ? PLATFORM_DOMAINS[input.platform] : '',
    today: todayDate.toISOString().slice(0, 10),
    since: sinceDate.toISOString().slice(0, 10),
    sinceIso: sinceDate.toISOString(),
    sinceEpoch: Math.floor(sinceDate.getTime() / 1000),
    range: input.ranges?.[rangeKey] ?? rangeKey,
  }
}

/** Substitutes `${var}` and `$var` placeholders in a single pass without recursive expansion. */
export function renderString(template: string, vars: TemplateVars): string {
  return template.replaceAll(
    PLACEHOLDER_RE,
    (full, braced: string | undefined, bare: string | undefined) => {
      const key = braced ?? bare ?? ''
      const value = Object.hasOwn(vars, key) ? vars[key] : undefined

      return value === undefined ? full : String(value)
    },
  )
}

/** Renders a string map (headers, query params, or form fields) with stringified substitutions. */
export function renderStringRecord(
  record: Readonly<Record<string, string>> | undefined,
  vars: TemplateVars,
): Record<string, string> {
  if (!record) return {}
  const out: Record<string, string> = {}

  for (const [key, value] of Object.entries(record)) {
    out[key] = renderString(value, vars)
  }

  return out
}

/**
 * Recursively renders JSON payloads, preserving numeric types when an entire string value
 * is a single `${var}` placeholder pointing to a numeric variable.
 */
export function renderJsonValue(value: unknown, vars: TemplateVars): unknown {
  if (typeof value === 'string') {
    const exact = EXACT_VAR_RE.exec(value)

    if (exact?.[1]) {
      const key = exact[1]
      const replacement = Object.hasOwn(vars, key) ? vars[key] : undefined

      if (typeof replacement === 'number') return replacement
    }

    return renderString(value, vars)
  }

  if (Array.isArray(value)) {
    return value.map((item) => renderJsonValue(item, vars))
  }

  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}

    for (const [key, entry] of Object.entries(value)) {
      if (!UNSAFE_SEGMENTS.has(key)) {
        out[key] = renderJsonValue(entry, vars)
      }
    }

    return out
  }

  return value
}

/** Safely traverses an object via dot-path using `Object.hasOwn`, rejecting prototype keys. */
export function readSafeDotPath(target: unknown, path: string): unknown {
  const segments = path.split('.')
  let current: unknown = target

  for (const segment of segments) {
    if (!segment || UNSAFE_SEGMENTS.has(segment)) return undefined
    if (current === null || typeof current !== 'object') return undefined
    if (!Object.hasOwn(current, segment)) return undefined
    current = (current as Record<string, unknown>)[segment]
  }

  return current
}
