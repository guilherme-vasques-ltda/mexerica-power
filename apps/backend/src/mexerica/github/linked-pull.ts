import { resolveGithubIssue } from '@/lib/agent/github-issue-lookup'
import { readPull } from '@/lib/agent/github-pull-health'
import { mergedAtOf } from '@/lib/agent/merged-at'
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { resolveReview } from './review-blockers'

import type { ResolvedResource } from '@/lib/agent/session-resource-lookup'
import type { SessionResource, sessionResourceInput } from '@/lib/agent/session-resources'
import type { z } from 'zod'

type GithubInput = Extract<z.infer<typeof sessionResourceInput>, { provider: 'github' }>

export async function resolveLinkedGitHubPull(
  input: GithubInput,
  integrationId: string,
  known: Pick<SessionResource, 'kind' | 'pullReview'>,
): Promise<ResolvedResource> {
  const { token } = await getInstallationToken(input.installationId)

  if (known.kind === 'issue')
    return resolveGithubIssue(input, integrationId, token, githubLookupError)
  const response = await githubFetch(
    `${GITHUB_API}/repos/${input.repository}/pulls/${input.number}`,
    {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    },
  )

  // An issue's number is not a pull request's: GitHub answers 404 there.
  if (response.status === 404)
    return resolveGithubIssue(input, integrationId, token, githubLookupError)
  if (!response.ok) throw githubLookupError(response, input.repository, input.number)
  const pr = (await response.json()) as {
    number: number
    title: string
    state: string
    merged: boolean
    draft?: boolean
    merged_at?: string | null
    mergeable_state?: string | null
    mergeable?: boolean | null
    user?: { login: string } | null
    head: { sha: string }
    base: { sha?: string; repo: { id: number; full_name: string } }
  }

  const mergedAt = mergedAtOf(pr.merged_at)

  const repository = pr.base.repo.full_name
  const read = await readPull(input.installationId, repository, pr.number, pr)

  if (pr.state === 'open' && !read)
    throw new AppError(
      409,
      'pull_revision_unconfirmed',
      'Could not verify the pull request revision. Try again.',
    )
  const pullReview = read ? resolveReview(read.review, known.pullReview) : null

  return {
    provider: 'github',
    integrationId,
    resourceId: `${pr.base.repo.id}/${pr.number}`,
    repository,
    number: pr.number,
    title: pr.title.slice(0, 300),
    state: pr.merged ? 'merged' : pr.state,
    url: `https://github.com/${repository}/pull/${pr.number}`,
    health: pullReview?.blockers[0] ?? null,
    pullReview,
    draft: Boolean(pr.draft),
    ...(mergedAt ? { mergedAt } : {}),
  }
}

/**
 * Why GitHub refused a pull request lookup, in words the agent can act on.
 * GitHub answers 403 both for a spent quota and for a denial; the rate-limit
 * headers tell them apart.
 */
function githubLookupError(response: Response, repository: string, number: number) {
  const header = (name: string) => response.headers.get(name) ?? undefined
  const remaining = header('x-ratelimit-remaining')
  const reset = header('x-ratelimit-reset')
  const retryAfter = header('retry-after')

  logEvent('warn', 'github.resource.lookup_failed', {
    status: response.status,
    rateLimitRemaining: remaining,
    rateLimitReset: reset,
    rateLimitResource: header('x-ratelimit-resource'),
    retryAfter,
  })
  if (response.status === 429 || (response.status === 403 && (remaining === '0' || retryAfter))) {
    let when = 'the hourly reset'

    if (retryAfter) when = `${retryAfter} seconds`
    else if (reset) when = `${new Date(Number(reset) * 1000).toISOString().slice(11, 16)} UTC`

    return new AppError(
      429,
      'github_rate_limited',
      `GitHub API rate limit reached for this App installation; retry after ${when}`,
    )
  }
  if (response.status === 403)
    return new AppError(
      403,
      'forbidden',
      `The GitHub App installation has no access to ${repository}; grant it the repository and pull request read permission`,
    )
  if (response.status === 404)
    return new AppError(
      404,
      'not_found',
      `${repository}#${String(number)} was not found, or the GitHub App installation cannot see ${repository}`,
    )

  return new AppError(502, 'resource_lookup_failed', `GitHub returned ${String(response.status)}`)
}
