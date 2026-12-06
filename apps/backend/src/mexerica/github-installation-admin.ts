import { getInstallation } from '@/lib/byos/github'
import { GITHUB_API, githubFetch, USER_AGENT } from '@/lib/byos/github-http'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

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

const GITHUB_ADMIN_REQUIRED_MESSAGE =
  'Só quem administra essa conta no GitHub pode ligá-la ao Mexerica.'

/** Refuses the link unless the person behind `token` administers the installation's account. */
export async function requireInstallationAdmin(
  token: string,
  installationId: number,
  flow: { t: string; u: string },
): Promise<void> {
  const account = await getInstallation(installationId).then(
    (installation) => installation.account,
    () => null,
  )

  if (account && (await userAdministersAccount(token, account))) return
  logEvent('warn', 'github.install.admin_rejected', {
    team_id: flow.t,
    user_id: flow.u,
    installation_id: installationId,
  })
  throw new AppError(403, 'github_admin_required', GITHUB_ADMIN_REQUIRED_MESSAGE)
}
