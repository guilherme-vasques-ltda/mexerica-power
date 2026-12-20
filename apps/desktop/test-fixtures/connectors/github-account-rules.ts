// Fictional GitHub accounts and account rules for the connectors preview.
// `&github=rules` shows two accounts with a default and owner/repo exceptions;
// `&github=rules-stale` shows an account that needs reconnecting. Saving updates
// the in-memory rules. Open Connectors, search `github` and pick GitHub.
import type {
  GithubAccountOption,
  GithubAccountRuleException,
  GithubAccountRulesView,
} from '../../src/mexerica/github-account-rules/contract'

const ANA = '64b5f1c2e4b0a1d2c3e4f5a1'
const ACME = '64b5f1c2e4b0a1d2c3e4f5a2'
const connectedAt = '2026-12-01T12:00:00.000Z'

const exceptions = (): GithubAccountRuleException[] => [
  { scope: 'owner', target: 'acme', connectionId: ACME },
  { scope: 'repo', target: 'ana-souza/pomar', connectionId: ANA },
]

function accounts(mode: string): GithubAccountOption[] {
  return [
    { id: ANA, login: 'ana-souza', status: 'connected' },
    {
      id: ACME,
      login: 'acme-labs',
      status: mode === 'rules-stale' ? 'reconnect_required' : 'connected',
    },
  ]
}

function personalCredentials(mode: string) {
  return accounts(mode).map((account) => ({
    id: account.id,
    provider: 'github',
    login: account.login,
    workspaceName: null,
    connectedAt,
    status: account.status,
  }))
}

function rulesView(mode: string, rules: GithubAccountRulesView['rules']): GithubAccountRulesView {
  const live = new Map(
    accounts(mode).map((account) => [account.id, account.status === 'connected']),
  )
  const status = (id: string | null) => {
    if (id === null) return null

    return live.get(id) ? 'ok' : 'stale'
  }

  return {
    rules,
    accounts: accounts(mode),
    status: {
      default: status(rules.defaultConnectionId),
      exceptions: rules.exceptions.map((rule) => (live.get(rule.connectionId) ? 'ok' : 'stale')),
    },
  }
}

export function githubAccountRuleMocks(params: URLSearchParams) {
  const mode = params.get('github') ?? ''
  const enabledMode = mode === 'rules' || mode === 'rules-stale'
  let rules = {
    enabled: true,
    defaultConnectionId: mode === 'rules-stale' ? ACME : ANA,
    exceptions: mode === 'rules-stale' ? exceptions().slice(0, 1) : exceptions(),
    revision: 1,
  }

  return {
    atlasListPersonalCredentials: () =>
      Promise.resolve(enabledMode ? personalCredentials(mode) : []),
    atlasGithubAccountRules: () => Promise.resolve(enabledMode ? rulesView(mode, rules) : null),
    atlasWriteGithubAccountRules: (
      _team: string,
      input: typeof rules,
    ): Promise<GithubAccountRulesView | null> => {
      rules = { ...input, revision: input.revision + 1 }

      return Promise.resolve(rulesView(mode, rules))
    },
  }
}
