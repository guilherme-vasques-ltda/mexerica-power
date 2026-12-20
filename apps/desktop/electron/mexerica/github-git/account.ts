// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson } from '../../agent/http.ts'

import { GithubGitError } from './network.ts'

import type { SignedIn } from '../../account-request.ts'

export type GithubInstallation = {
  installationId: number
  accountLogin: string
  accountType?: 'User' | 'Organization'
}
export type GithubToken = {
  token: string
  expiresAt: string | null
  commitCoAuthor: { name: string; email: string } | null
}

async function get<T>(account: SignedIn, route: string): Promise<T> {
  try {
    return await callJson<T>('GET', route, undefined, 5000, account)
  } catch (error: unknown) {
    if (error instanceof Error && 'status' in error && typeof error.status === 'number') {
      if (error.status === 401 || error.status === 403)
        throw new GithubGitError('auth', 'GitHub connection is unavailable')
      if (error.status === 404)
        throw new GithubGitError('not-found', 'GitHub connection is unavailable')
    }
    if (
      error instanceof Error &&
      /backend request failed|fetch failed|timed out/i.test(error.message)
    )
      throw new GithubGitError('network', 'GitHub is unreachable')

    throw new GithubGitError('unknown', 'GitHub connection is unavailable')
  }
}

export async function resolveGithubInstallation(
  account: SignedIn,
  teamId: string,
  owner: string,
): Promise<GithubInstallation | null> {
  // The server picks the personal or team account for each repository (MEP-1351).
  const result = await get<{ installations?: unknown }>(
    account,
    `/teams/${encodeURIComponent(teamId)}/github-installations`,
  )

  if (!result || !Array.isArray(result.installations))
    throw new GithubGitError('unknown', 'GitHub connection is unavailable')
  const installations = result.installations as GithubInstallation[]
  const match = installations.find(
    (item) =>
      typeof item.installationId === 'number' &&
      typeof item.accountLogin === 'string' &&
      item.accountLogin.toLowerCase() === owner.toLowerCase(),
  )

  if (!match) return null
  const accountType =
    match.accountType === 'Organization' || match.accountType === 'User'
      ? match.accountType
      : undefined

  return {
    installationId: match.installationId,
    accountLogin: match.accountLogin,
    ...(accountType ? { accountType } : {}),
  }
}

export async function githubToken(
  account: SignedIn,
  teamId: string,
  installationId: number,
): Promise<GithubToken> {
  const result = await get<GithubToken | null>(
    account,
    `/teams/${encodeURIComponent(teamId)}/github-installations/${String(installationId)}/token`,
  )

  if (!result || typeof result.token !== 'string' || !result.token)
    throw new GithubGitError('auth', 'GitHub authentication is unavailable')

  return {
    token: result.token,
    expiresAt: typeof result.expiresAt === 'string' ? result.expiresAt : null,
    commitCoAuthor:
      result.commitCoAuthor &&
      typeof result.commitCoAuthor.name === 'string' &&
      typeof result.commitCoAuthor.email === 'string'
        ? { name: result.commitCoAuthor.name, email: result.commitCoAuthor.email }
        : null,
  }
}
