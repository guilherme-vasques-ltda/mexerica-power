// GitHub account rules (MEP-1351): pick the member's account by exact repository,
// by owner (org or user), or the default. Pure: callers load the rules and accounts.
export type GithubAccountRuleScope = 'owner' | 'repo'

export type GithubAccountRuleException = {
  scope: GithubAccountRuleScope
  target: string
  connectionId: string
}

export type GithubAccountRules = {
  enabled: boolean
  defaultConnectionId: string | null
  exceptions: GithubAccountRuleException[]
}

export type GithubAccountRef = { id: string; live: boolean }
export type GithubAccountTarget = { owner?: string; repo?: string }
export type GithubAccountRuleSource = 'repo' | 'owner' | 'default' | 'none'
export type GithubAccountRuleStatus = 'ok' | 'stale'

export type ResolvedGithubAccount = {
  connectionId?: string
  source: GithubAccountRuleSource
  stale: boolean
}

export type GithubAccountRulesStatus = {
  default: GithubAccountRuleStatus | null
  exceptions: GithubAccountRuleStatus[]
}

const normalize = (value: string) => value.trim().toLowerCase()

const accountStatus = (accounts: readonly GithubAccountRef[], connectionId: string) =>
  accounts.some((account) => account.id === connectionId && account.live) ? 'ok' : 'stale'

function resolveRule(
  connectionId: string | null,
  source: Exclude<GithubAccountRuleSource, 'none'>,
  accounts: readonly GithubAccountRef[],
): ResolvedGithubAccount {
  if (connectionId === null) return { source: 'none', stale: false }
  if (accountStatus(accounts, connectionId) === 'stale') return { source, stale: true }

  return { connectionId, source, stale: false }
}

/**
 * The account for a target: exact `owner/repo` exception, then `owner`, then the default.
 * A rule pointing at a missing or reconnecting account is stale and never falls through to a
 * lower rule, which could act as the wrong identity.
 */
export function resolveGithubAccount(
  rules: GithubAccountRules | null | undefined,
  target: GithubAccountTarget,
  accounts: readonly GithubAccountRef[],
): ResolvedGithubAccount {
  if (!rules?.enabled) return { source: 'none', stale: false }
  const owner = target.owner ? normalize(target.owner) : null
  const repo = target.repo ? normalize(target.repo) : null
  const full = owner && repo ? `${owner}/${repo}` : null
  const repoRule =
    full === null
      ? undefined
      : rules.exceptions.find((rule) => rule.scope === 'repo' && normalize(rule.target) === full)

  if (repoRule) return resolveRule(repoRule.connectionId, 'repo', accounts)
  const ownerRule =
    owner === null
      ? undefined
      : rules.exceptions.find((rule) => rule.scope === 'owner' && normalize(rule.target) === owner)

  if (ownerRule) return resolveRule(ownerRule.connectionId, 'owner', accounts)

  return resolveRule(rules.defaultConnectionId, 'default', accounts)
}

/** Per-rule stale flags for the app to warn about an account that disappeared or needs reconnecting. */
export function ruleStatus(
  rules: GithubAccountRules | null | undefined,
  accounts: readonly GithubAccountRef[],
): GithubAccountRulesStatus {
  if (!rules) return { default: null, exceptions: [] }

  return {
    default:
      rules.defaultConnectionId === null
        ? null
        : accountStatus(accounts, rules.defaultConnectionId),
    exceptions: rules.exceptions.map((rule) => accountStatus(accounts, rule.connectionId)),
  }
}
