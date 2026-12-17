import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { teamByosBindings } from '@/models'

import { BotDispatchTransientError } from './idempotency'

export type GithubPermissionVerdict = 'allowed' | 'denied'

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

/**
 * Reconcile an ambiguous prior confirmation attempt by checking recent comments
 * for the deterministic delivery marker before posting a duplicate.
 */
export async function findGithubConfirmationComment(
  installationId: number,
  repository: string,
  issueNumber: number,
  marker: string,
): Promise<string | undefined> {
  let response: Response

  try {
    const { token } = await getInstallationToken(installationId)

    response = await githubFetch(
      `${GITHUB_API}/repos/${repository}/issues/${String(issueNumber)}/comments?per_page=30&sort=created&direction=desc`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } },
    )
  } catch (error) {
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'GitHub comment lookup failed',
    )
  }

  if (response.status >= 500 || (await isGithubRateLimitResponse(response))) {
    throw new BotDispatchTransientError(`GitHub comment lookup returned ${String(response.status)}`)
  }
  if (!response.ok) return undefined
  const items = (await response.json().catch(() => null)) as
    { id?: number; body?: string | null }[] | null

  if (!Array.isArray(items)) return undefined
  const match = items.find((item) => typeof item.body === 'string' && item.body.includes(marker))

  return typeof match?.id === 'number' ? String(match.id) : undefined
}
