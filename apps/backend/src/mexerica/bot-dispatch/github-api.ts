import { getInstallationToken } from '@/lib/byos/github'
import { getGithubAppSlug } from '@/lib/byos/github-app-auth'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { teamByosBindings } from '@/models'

import { BotDispatchTransientError } from './idempotency'

export type GithubPermissionVerdict = 'allowed' | 'denied'

export const GITHUB_COMMENT_POST_TIMEOUT_MS = 30_000

const RATE_LIMIT_BODY_PATTERN = /rate limit|secondary rate|abuse/i

export async function isGithubRateLimitResponse(response: Response): Promise<boolean> {
  if (response.status === 429) return true
  if (response.status !== 403) return false
  if (response.headers.get('x-ratelimit-remaining') === '0') return true
  if (response.headers.get('retry-after')) return true
  const text = await response.text().catch(() => '')

  return RATE_LIMIT_BODY_PATTERN.test(text)
}

export async function findTeamsForGithubInstallation(installationId: number): Promise<string[]> {
  const rows = await teamByosBindings()
    .find({ 'githubInstallations.installationId': installationId }, { projection: { _id: 1 } })
    .toArray()

  return rows.map((row) => row._id.toHexString())
}

export async function checkGithubWritePermission(
  installationId: number,
  repository: string,
  login: string,
): Promise<GithubPermissionVerdict> {
  let response: Response

  try {
    const { token } = await getInstallationToken(installationId)

    response = await githubFetch(
      `${GITHUB_API}/repos/${repository}/collaborators/${encodeURIComponent(login)}/permission`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } },
    )
  } catch (error) {
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'GitHub permission lookup failed',
    )
  }

  if (response.status >= 500 || (await isGithubRateLimitResponse(response))) {
    throw new BotDispatchTransientError(`GitHub permission API returned ${String(response.status)}`)
  }
  if (!response.ok) return 'denied'
  const { permission } = (await response.json()) as { permission?: string }

  return permission === 'admin' || permission === 'write' ? 'allowed' : 'denied'
}

export async function postGithubConfirmationComment(
  installationId: number,
  repository: string,
  issueNumber: number,
  body: string,
): Promise<string | undefined> {
  let response: Response

  try {
    const { token } = await getInstallationToken(installationId)

    response = await githubFetch(
      `${GITHUB_API}/repos/${repository}/issues/${String(issueNumber)}/comments`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(GITHUB_COMMENT_POST_TIMEOUT_MS),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body }),
      },
    )
  } catch (error) {
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'GitHub comment POST failed',
    )
  }

  if (response.status >= 500 || (await isGithubRateLimitResponse(response))) {
    throw new BotDispatchTransientError(`GitHub comment POST returned ${String(response.status)}`)
  }
  if (!response.ok) {
    throw new Error(`GitHub comment POST returned ${String(response.status)}`)
  }
  const created = (await response.json().catch(() => null)) as { id?: number } | null

  return typeof created?.id === 'number' ? String(created.id) : undefined
}

const GITHUB_RECONCILE_PER_PAGE = 100
const GITHUB_RECONCILE_MAX_PAGES = 10
const REL_NEXT_PATTERN = /;\s*rel="next"/i

type GithubCommentItem = {
  id?: number
  created_at?: string
  body?: string | null
  user?: { login?: string | null; type?: string | null } | null
}

function isExpectedGithubBotAuthor(item: GithubCommentItem, expectedLogin: string): boolean {
  return (
    item.user?.type === 'Bot' &&
    typeof item.user.login === 'string' &&
    item.user.login.toLowerCase() === expectedLogin
  )
}

function hasNextGithubPage(response: Response, itemCount: number): boolean {
  const linkHeader = response.headers.get('link') ?? ''

  if (linkHeader) return linkHeader.split(',').some((part) => REL_NEXT_PATTERN.test(part))

  return itemCount >= GITHUB_RECONCILE_PER_PAGE
}

async function fetchGithubCommentsPage(
  token: string,
  repository: string,
  issueNumber: number,
  page: number,
  sinceParam: string,
): Promise<{ items: GithubCommentItem[]; hasNextPage: boolean }> {
  let response: Response

  try {
    response = await githubFetch(
      `${GITHUB_API}/repos/${repository}/issues/${String(issueNumber)}/comments?per_page=${String(GITHUB_RECONCILE_PER_PAGE)}&page=${String(page)}${sinceParam}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } },
    )
  } catch (error) {
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'GitHub comment lookup failed',
    )
  }
  if (!response.ok) {
    throw new BotDispatchTransientError(
      `GitHub comment reconciliation returned ${String(response.status)}`,
    )
  }
  const items = (await response.json().catch(() => null)) as GithubCommentItem[] | null

  if (!Array.isArray(items)) {
    throw new BotDispatchTransientError('GitHub comment reconciliation returned invalid JSON')
  }

  return { items, hasNextPage: hasNextGithubPage(response, items.length) }
}

type IdentifiedGithubComment = GithubCommentItem & { id: number }

async function keepOldestGithubComment(
  token: string,
  repository: string,
  matches: IdentifiedGithubComment[],
) {
  const createdAt = ({ created_at }: GithubCommentItem) => Date.parse(created_at ?? '') || 0
  const [oldest, ...duplicates] = matches.toSorted(
    (a, b) => createdAt(a) - createdAt(b) || a.id - b.id,
  )

  for (const { id } of duplicates) {
    const result = await githubFetch(
      `${GITHUB_API}/repos/${repository}/issues/comments/${String(id)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      },
    ).catch(() => {
      throw new BotDispatchTransientError('GitHub duplicate comment removal failed')
    })

    if (!result.ok && result.status !== 404) {
      throw new BotDispatchTransientError(
        `GitHub duplicate comment removal returned ${String(result.status)}`,
      )
    }
  }

  return oldest && String(oldest.id)
}

/**
 * Reconcile an ambiguous prior confirmation attempt by paginating issue/PR
 * comments (optionally bounded by `since`) and accepting ONLY comments authored
 * by our GitHub App bot containing the deterministic delivery marker. Review
 * cleanup requires an exact first-line marker and a complete scan before deleting.
 */
export async function findGithubConfirmationComment(
  installationId: number,
  repository: string,
  issueNumber: number,
  marker: string,
  options?: { appSlug?: string; since?: Date; removeDuplicates?: boolean },
): Promise<string | undefined> {
  const slug = (options?.appSlug ?? getGithubAppSlug())?.trim()

  if (!slug) {
    throw new BotDispatchTransientError(
      'GitHub App slug is required to verify confirmation comment authorship',
    )
  }
  const expectedLogin = `${slug.toLowerCase()}[bot]`
  const sinceParam = options?.since
    ? `&since=${encodeURIComponent(options.since.toISOString())}`
    : ''
  const { token } = await getInstallationToken(installationId).catch((error: unknown) => {
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'GitHub token lookup failed',
    )
  })

  const matches: IdentifiedGithubComment[] = []

  for (let page = 1; page <= GITHUB_RECONCILE_MAX_PAGES; page += 1) {
    const { items, hasNextPage } = await fetchGithubCommentsPage(
      token,
      repository,
      issueNumber,
      page,
      sinceParam,
    )

    for (const item of items) {
      if (!isExpectedGithubBotAuthor(item, expectedLogin) || typeof item.body !== 'string') continue
      if (!options?.removeDuplicates) {
        if (item.body.includes(marker) && typeof item.id === 'number') return String(item.id)
        continue
      }
      if (item.body.split(/\r?\n/u, 1)[0] !== marker) continue
      if (typeof item.id !== 'number' || !Number.isSafeInteger(item.id) || item.id <= 0)
        throw new BotDispatchTransientError('GitHub review comment has an invalid ID')
      if (!matches.some(({ id }) => id === item.id)) matches.push({ ...item, id: item.id })
    }
    if (!hasNextPage) return keepOldestGithubComment(token, repository, matches)
  }

  throw new BotDispatchTransientError(
    'GitHub confirmation comment reconciliation exceeded maximum page limit',
  )
}
