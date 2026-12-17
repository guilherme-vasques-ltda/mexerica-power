import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { teamByosBindings } from '@/models'

import { BotDispatchTransientError } from './idempotency'

export type GithubPermissionVerdict = 'allowed' | 'denied'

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

  if (response.status === 429 || response.status >= 500) {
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
  const { token } = await getInstallationToken(installationId)
  const response = await githubFetch(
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

  if (!response.ok) {
    throw new Error(`GitHub comment POST returned ${String(response.status)}`)
  }
  const created = (await response.json().catch(() => null)) as { id?: number } | null

  return typeof created?.id === 'number' ? String(created.id) : undefined
}
