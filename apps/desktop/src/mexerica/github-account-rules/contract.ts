import { parseAtlasError } from '../../api/errors.ts'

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
  revision: number
}
export type GithubAccountOption = {
  id: string
  login: string
  status: 'connected' | 'reconnect_required'
}
export type GithubAccountRulesStatus = {
  default: 'ok' | 'stale' | null
  exceptions: ('ok' | 'stale')[]
}
export type GithubAccountRulesView = {
  rules: GithubAccountRules
  accounts: GithubAccountOption[]
  status: GithubAccountRulesStatus
}
export const githubAccountRulesPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/mexerica/github-account-rules`

/** An older server, the server switch off, or a member who may not read it: hide the section. */
export function githubAccountRulesUnavailable(error: unknown): boolean {
  const { code } = parseAtlasError(error)

  return (
    code === 'github_account_rules_disabled' ||
    code === 'route_not_found' ||
    code === 'not_found' ||
    code === 'forbidden'
  )
}

const isScope = (value: unknown): value is GithubAccountRuleScope =>
  value === 'owner' || value === 'repo'
const isStatus = (value: unknown): value is 'ok' | 'stale' => value === 'ok' || value === 'stale'

function parseRule(value: unknown): GithubAccountRuleException | null {
  if (!value || typeof value !== 'object') return null
  const rule = value as Record<string, unknown>

  return isScope(rule.scope) &&
    typeof rule.target === 'string' &&
    typeof rule.connectionId === 'string'
    ? { scope: rule.scope, target: rule.target, connectionId: rule.connectionId }
    : null
}

function parseAccount(value: unknown): GithubAccountOption | null {
  if (!value || typeof value !== 'object') return null
  const account = value as Record<string, unknown>

  return typeof account.id === 'string' &&
    typeof account.login === 'string' &&
    (account.status === 'connected' || account.status === 'reconnect_required')
    ? {
        id: account.id,
        login: account.login,
        status: account.status,
      }
    : null
}

/** Reads the server's rules answer; a shape this app does not know hides the section. */
export function parseGithubAccountRules(value: unknown): GithubAccountRulesView | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>
  const rawRules = body.rules
  const accounts = body.accounts
  const status = body.status

  if (!rawRules || typeof rawRules !== 'object' || !Array.isArray(accounts)) return null
  if (!status || typeof status !== 'object') return null
  const record = rawRules as Record<string, unknown>
  const parsedRules = Array.isArray(record.exceptions) ? record.exceptions.map(parseRule) : null
  const rules = parsedRules?.filter((rule): rule is GithubAccountRuleException => rule !== null)

  if (
    typeof record.enabled !== 'boolean' ||
    !(record.defaultConnectionId === null || typeof record.defaultConnectionId === 'string') ||
    !parsedRules ||
    !rules ||
    rules.length !== parsedRules.length ||
    typeof record.revision !== 'number' ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 0
  ) {
    return null
  }
  const parsedAccounts = accounts.map(parseAccount)
  const accountList = parsedAccounts.filter(
    (account): account is GithubAccountOption => account !== null,
  )

  if (accountList.length !== parsedAccounts.length) return null
  const statusRecord = status as Record<string, unknown>
  const statusExceptions = statusRecord.exceptions
  const statusDefault = statusRecord.default

  if (
    !(statusDefault === null || isStatus(statusDefault)) ||
    !Array.isArray(statusExceptions) ||
    !statusExceptions.every(isStatus)
  ) {
    return null
  }

  return {
    rules: {
      enabled: record.enabled,
      defaultConnectionId: record.defaultConnectionId,
      exceptions: rules,
      revision: record.revision,
    },
    accounts: accountList,
    status: {
      default: statusDefault,
      exceptions: statusExceptions,
    },
  }
}

const WRITE_ERRORS = {
  github_account_rules_conflict: 'conflict',
  github_account_rules_unknown_account: 'unknown',
  validation_error: 'invalid',
} as const

export type GithubAccountRulesError = (typeof WRITE_ERRORS)[keyof typeof WRITE_ERRORS]

export function githubAccountRulesWriteError(error: unknown): GithubAccountRulesError | undefined {
  const { code } = parseAtlasError(error)

  return code && Object.hasOwn(WRITE_ERRORS, code)
    ? WRITE_ERRORS[code as keyof typeof WRITE_ERRORS]
    : undefined
}

/** The member's rules; null on an old or switched-off server, or an answer this app cannot read. */
export async function readGithubAccountRules(
  teamId: string,
): Promise<GithubAccountRulesView | null> {
  try {
    return parseGithubAccountRules(await window.api.atlasGithubAccountRules(teamId))
  } catch (err) {
    if (githubAccountRulesUnavailable(err)) return null
    throw err
  }
}

export async function writeGithubAccountRules(
  teamId: string,
  input: GithubAccountRules,
): Promise<GithubAccountRulesView | null> {
  return parseGithubAccountRules(await window.api.atlasWriteGithubAccountRules(teamId, input))
}
