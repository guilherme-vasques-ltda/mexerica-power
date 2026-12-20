import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  githubAccountRulesPath,
  githubAccountRulesUnavailable,
  githubAccountRulesWriteError,
  parseGithubAccountRules,
} from './contract.ts'

const failure = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'x' })}`)

const answer = {
  rules: {
    enabled: true,
    defaultConnectionId: 'a1',
    exceptions: [{ scope: 'owner', target: 'acme', connectionId: 'a2' }],
    revision: 2,
  },
  accounts: [
    { id: 'a1', login: 'ana-souza', status: 'connected' },
    { id: 'a2', login: 'acme-labs', status: 'reconnect_required' },
  ],
  status: { default: 'ok', exceptions: ['stale'] },
}

test('reads the rules answer of a new server', () => {
  assert.deepEqual(parseGithubAccountRules(answer), answer)
})

test('a broken or unknown answer hides the section instead of guessing', () => {
  assert.equal(parseGithubAccountRules(null), null)
  assert.equal(
    parseGithubAccountRules({ ...answer, rules: { ...answer.rules, revision: -1 } }),
    null,
  )
  assert.equal(
    parseGithubAccountRules({
      ...answer,
      accounts: [{ id: 'a1', login: 'ana', status: 'other' }],
    }),
    null,
  )
  assert.equal(
    parseGithubAccountRules({
      ...answer,
      rules: { ...answer.rules, exceptions: [{ scope: 'team', target: 'x', connectionId: 'a1' }] },
    }),
    null,
  )
})

test('requests go to the team rules route', () => {
  assert.equal(githubAccountRulesPath('team 1'), '/teams/team%201/mexerica/github-account-rules')
})

test('an old or switched-off server hides the section; a conflict from a new one does not', () => {
  assert.equal(githubAccountRulesUnavailable(failure('route_not_found')), true)
  assert.equal(githubAccountRulesUnavailable(failure('github_account_rules_disabled')), true)
  assert.equal(githubAccountRulesUnavailable(failure('github_account_rules_conflict')), false)
})

test('write errors map to human reasons', () => {
  assert.equal(githubAccountRulesWriteError(failure('github_account_rules_conflict')), 'conflict')
  assert.equal(
    githubAccountRulesWriteError(failure('github_account_rules_unknown_account')),
    'unknown',
  )
  assert.equal(githubAccountRulesWriteError(failure('validation_error')), 'invalid')
  assert.equal(githubAccountRulesWriteError(new Error('offline')), undefined)
})
