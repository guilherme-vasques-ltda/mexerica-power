import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { logEvent } from '@/lib/observability'
import { isGithubRateLimitResponse } from '@/mexerica/bot-dispatch/github-api'

/** `orThrow`: an outage or a spent quota throws, so it is never read as an answer about the PR. */
type Ask = { signal?: AbortSignal; orThrow?: boolean }

export async function getJson<T>(token: string, path: string, ask: Ask = {}): Promise<T | null> {
  const response = await githubFetch(`${GITHUB_API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    ...(ask.signal ? { signal: ask.signal } : {}),
  })

  if (!response.ok) {
    logEvent('warn', 'github.resource.health_lookup_failed', { status: response.status })
    if (ask.orThrow && (response.status >= 500 || (await isGithubRateLimitResponse(response))))
      throw new Error(`GitHub gave no answer: ${String(response.status)}`)

    return null
  }

  return (await response.json()) as T
}

const REVIEW_PAGES = 20

/** Read reviews oldest first and keep confirmed entries when a later page is unavailable. */
export async function readPullReviews<T>(token: string, path: string, ask: Ask = {}) {
  const items: T[] = []

  for (let page = 1; page <= REVIEW_PAGES; page++) {
    const batch = await getJson<T[]>(token, `${path}?per_page=100&page=${String(page)}`, ask).catch(
      (error: unknown) => {
        if (ask.orThrow) throw error

        return null
      },
    )

    if (!Array.isArray(batch)) break
    items.push(...batch)
    if (batch.length < 100) return { items, complete: true }
  }

  return { items, complete: false }
}

type PullVersion = {
  state: string
  head?: { sha: string }
  base?: { sha?: string }
}

/** Check that a pull's commit pair and state stayed the same during the read. */
export function samePullVersion(before: PullVersion, after: PullVersion | null) {
  return Boolean(
    after &&
    before.head?.sha &&
    after.head?.sha === before.head.sha &&
    before.base?.sha === after.base?.sha &&
    before.state === after.state,
  )
}
