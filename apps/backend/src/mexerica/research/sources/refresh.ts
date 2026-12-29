import { parseDirectHtml } from '@/mexerica/websearch/parsers'
import { sanitizeFetchedPage, WEB_OUTSIDE_WARNING } from '@/mexerica/websearch/sanitize'

import { expiresAt, HOUR, QUIET_MS, sourceUrl } from './model'

import type { ManagedSource, ManagedSourceStore, SourceCopy, SourceOwner } from './model'
import type { ResearchOutcome } from '../run'
import type { DomainPolicy } from '@/mexerica/websearch/domain-policy'
import type { SafeFetchResult } from '@/mexerica/websearch/policy-types'

export type ManagedSourceDeps = {
  store: ManagedSourceStore
  now: () => Date
  policy: () => DomainPolicy
  fetch: (url: string) => Promise<SafeFetchResult>
  authorize: (owner: SourceOwner) => Promise<boolean>
}

const acceptable = (
  result: SafeFetchResult,
  original: string,
): result is Extract<SafeFetchResult, { ok: true }> =>
  result.ok &&
  result.status === 200 &&
  !!result.finalUrl &&
  new URL(result.finalUrl).origin === new URL(original).origin &&
  /^text\/(?:plain|markdown|html)(?:;|$)/iu.test(result.contentType)

async function loadCopy(
  deps: ManagedSourceDeps,
  url: string,
): Promise<SourceCopy | null | 'revoked'> {
  const response = await deps.fetch(url).catch(() => null)

  // The fetcher still reports the status if reading the response body exceeded the limit.
  if (response?.status && [401, 403, 404, 410].includes(response.status)) return 'revoked'
  if (
    response &&
    !response.ok &&
    [
      'websearch_ssrf_blocked',
      'websearch_domain_blocked',
      'websearch_domain_not_allowed',
      'websearch_too_many_redirects',
      'websearch_redirect_blocked',
      'websearch_redirect_invalid',
    ].includes(response.code)
  )
    return 'revoked'

  // A source read is never allowed to gain access through a redirect.
  if (!response || !acceptable(response, url) || !sourceUrl(response.finalUrl, deps.policy()))
    return null
  const extracted = parseDirectHtml(response.body, response.contentType)
  const { page } = sanitizeFetchedPage({
    url,
    finalUrl: response.finalUrl,
    title: extracted.title,
    text: extracted.text,
    contentType: response.contentType,
    streamTruncated: response.truncated,
  })

  return page.text.trim()
    ? { title: page.title, text: page.text, truncated: page.truncated, readAt: deps.now() }
    : null
}

export async function readManagedSource(deps: ManagedSourceDeps, owner: SourceOwner) {
  if (!(await deps.authorize(owner))) return null
  const row = await deps.store.get(owner)

  return row && sourceUrl(row.url, deps.policy()) ? row : null
}

export async function refreshSource(
  deps: ManagedSourceDeps,
  owner: SourceOwner,
  source: ManagedSource,
  manual: boolean,
) {
  if (!(await deps.authorize(owner)) || !sourceUrl(source.url, deps.policy())) return null
  const now = deps.now()
  const gap = manual ? QUIET_MS : source.refreshHours * HOUR
  const before = new Date(now.getTime() - gap)

  if (await deps.store.claim(owner, source.revision, before, now)) {
    const copy = await loadCopy(deps, source.url)

    if (!(await deps.authorize(owner)) || !sourceUrl(source.url, deps.policy())) return null
    await deps.store.settle(owner, source.revision, now, copy)
  }
  const current = await readManagedSource(deps, owner)

  return current?.revision === source.revision ? current : null
}

export function sourceAnswer(
  source: ManagedSource,
  now: Date,
  requireCurrent: boolean,
): ResearchOutcome | null {
  const copy = source.copy
  const validUntil = expiresAt(source)

  if (!copy || !validUntil) return null
  const stale = now >= validUntil || source.attemptFailed === true

  if (stale && requireCurrent) return null

  return {
    ok: true,
    answer: {
      service: 'Mexerica',
      sources: [
        {
          title: copy.title,
          url: source.url,
          domain: new URL(source.url).hostname,
          readAt: copy.readAt.toISOString(),
          validUntil: validUntil.toISOString(),
          ...(source.attemptFailed ? { refreshFailed: true as const } : {}),
        },
      ],
      text: copy.text,
      truncated: copy.truncated,
      note: stale
        ? `${WEB_OUTSIDE_WARNING} The last confirmed read was ${copy.readAt.toISOString()}. The source may be out of date. State this beside any claim based on it. Do not rely on it when confirmation is required.`
        : `${WEB_OUTSIDE_WARNING} Cite the page, with its link.`,
    },
  }
}
