// Resolves the member's GitHub account from their rules for a proxy call.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { ownPersonalCredentialOptions } from '@/lib/personal-credentials'

import { resolveGithubAccount } from './resolve'
import { getGithubAccountRules } from './store'

import type { GithubAccountTarget } from './resolve'

/**
 * The account the member's rules choose for this target; undefined keeps today's behaviour.
 * A rule naming a removed or reconnecting account asks which account to use, even when only one
 * other account is left, so the call never runs as an identity the member did not pick there.
 */
export async function ruleConnectionId(
  teamId: string,
  userId: string,
  target: GithubAccountTarget,
): Promise<string | undefined> {
  if (!config.mexericaGithubAccountRules.enabled) return undefined
  const rules = await getGithubAccountRules(teamId, userId)

  if (!rules.enabled) return undefined
  const options = (await ownPersonalCredentialOptions(userId, teamId)).filter(
    (account) => account.provider === 'github',
  )
  const accounts = options.map((account) => ({
    id: account.id,
    live: account.status === 'connected',
  }))
  const resolved = resolveGithubAccount(rules, target, accounts)

  if (resolved.stale) {
    throw new AppError(
      409,
      'personal_credential_account_required',
      'The account chosen for this owner or repository was removed or needs reconnecting: ask which account to use, then name it with connectionId',
      {
        accounts: options
          .filter((account) => account.status === 'connected')
          .map(({ id, login }) => ({ id, login })),
      },
    )
  }

  return resolved.connectionId
}

/** The owner and repository a proxied GitHub read is about: `/repos/OWNER/REPO…`, `/orgs/OWNER…` or `/users/OWNER…`. */
export function githubReadTarget(
  url: string,
  repo?: { owner: string; repo: string },
): GithubAccountTarget {
  if (repo) return repo
  const [head, owner] = new URL(url).pathname.split('/').filter(Boolean)

  return (head === 'orgs' || head === 'users') && owner ? { owner } : {}
}
