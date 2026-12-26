// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GithubApiError, GithubAppNotConfigured } from '@/lib/byos/github'
import { AppError } from '@/lib/errors'

import type { GithubInstallationBinding } from '@/models'

export function publicView(b: GithubInstallationBinding) {
  return {
    id: b.id.toHexString(),
    installationId: b.installationId,
    accountLogin: b.accountLogin,
    accountType: b.accountType,
    accountId: b.accountId,
    targetType: b.targetType,
    createdAt: b.createdAt,
  }
}

/** `handleGithubError` for reads inside a repository, which may be missing or out of reach. */
export function handleGithubRepoError(e: unknown, permission: string, fallbackMsg: string): never {
  if (e instanceof GithubApiError) {
    if (e.status === 404)
      throw new AppError(
        404,
        'repo_not_found',
        'Repository not found or not accessible to this installation',
      )
    if (e.status === 403)
      throw new AppError(
        403,
        'repo_forbidden',
        `Installation does not have ${permission} access to this repository`,
      )
  }
  handleGithubError(e, fallbackMsg)
}

export function handleGithubError(e: unknown, fallbackMsg: string): never {
  if (e instanceof GithubAppNotConfigured) {
    throw new AppError(503, 'github_app_not_configured', e.message)
  }
  if (e instanceof GithubApiError) {
    if (e.status === 404) {
      throw new AppError(
        404,
        'github_installation_not_found',
        'GitHub App cannot access this installation. Ensure the App is installed.',
      )
    }
    // GitHub answered 503 ("No server is currently available"): an outage on its
    // side the client can retry. Only a real 503 from GitHub: githubFetch makes
    // its own 502 and 504 for transport failures and timeouts, which stay errors.
    if (e.status === 503) {
      throw new AppError(503, 'github_unavailable', e.message)
    }
    throw new AppError(502, 'github_api_error', e.message)
  }
  throw new AppError(500, 'github_unknown_error', `${fallbackMsg}: ${(e as Error).message}`)
}

/** GETs a path under `base` as JSON; `operation` names it in the error a failure raises. */
export function githubJsonFor(token: string, base: string) {
  return async <T>(path: string, operation = 'request'): Promise<T> => {
    const res = await fetch(`${base}${path}`, {
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'mexerica-backend',
      },
      signal: AbortSignal.timeout(30_000),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => '')

      throw new GithubApiError(
        res.status,
        `GitHub API ${operation} failed: ${String(res.status)} ${text}`,
      )
    }

    return (await res.json()) as T
  }
}
