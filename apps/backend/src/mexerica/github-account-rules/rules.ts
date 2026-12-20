// Resolves the member's GitHub account from their rules for a proxy call.
import { config } from '@/config'
import { ownPersonalCredentialOptions } from '@/lib/personal-credentials'

import { resolveGithubAccount } from './resolve'
import { getGithubAccountRules } from './store'

import type { GithubAccountTarget } from './resolve'

/** The account the member's rules choose for this target; undefined keeps today's behaviour. */
export async function ruleConnectionId(
  teamId: string,
  userId: string,
  target: GithubAccountTarget,
): Promise<string | undefined> {
  if (!config.mexericaGithubAccountRules.enabled) return undefined
  const rules = await getGithubAccountRules(teamId, userId)

  if (!rules.enabled) return undefined
  const accounts = (await ownPersonalCredentialOptions(userId, teamId))
    .filter((account) => account.provider === 'github')
    .map((account) => ({ id: account.id, live: account.status === 'connected' }))
  const resolved = resolveGithubAccount(rules, target, accounts)

  return resolved.stale ? undefined : resolved.connectionId
}
