import { GITHUB_API, githubFetch, USER_AGENT } from '@/lib/byos/github-http'

type InstallationAccount = { id: number; login: string; type: string }

async function userGet<T>(token: string, path: string): Promise<T | null> {
  const res = await githubFetch(`${GITHUB_API}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': USER_AGENT,
    },
  })

  return res.ok ? ((await res.json().catch(() => null)) as T | null) : null
}

/**
 * Whether the GitHub user behind `token` administers the account the App is
 * installed on: the account itself for a user account, an active owner for an
 * organization. Any failure or doubt answers false.
 */
export async function userAdministersAccount(
  token: string,
  account: InstallationAccount,
): Promise<boolean> {
  try {
    if (account.type === 'User') {
      const user = await userGet<{ id?: number }>(token, '/user')

      return user?.id === account.id
    }
    if (account.type !== 'Organization') return false
    const membership = await userGet<{ state?: string; role?: string }>(
      token,
      `/user/memberships/orgs/${encodeURIComponent(account.login)}`,
    )

    return membership?.state === 'active' && membership.role === 'admin'
  } catch {
    return false
  }
}

export const GITHUB_ADMIN_REQUIRED_MESSAGE =
  'Só quem administra essa conta no GitHub pode ligá-la ao Mexerica.'
