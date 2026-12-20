import { describe, expect, test } from 'bun:test'

import { resolveGithubAccount, ruleStatus } from './resolve'

import type { GithubAccountRef, GithubAccountRules } from './resolve'

const accounts: GithubAccountRef[] = [
  { id: 'a1', live: true },
  { id: 'a2', live: true },
  { id: 'old', live: false },
]

const rules = (overrides: Partial<GithubAccountRules> = {}): GithubAccountRules => ({
  enabled: true,
  defaultConnectionId: 'a1',
  exceptions: [],
  ...overrides,
})

describe('resolveGithubAccount', () => {
  test('repo beats owner and owner beats default', () => {
    const configured = rules({
      exceptions: [
        { scope: 'owner', target: 'acme', connectionId: 'a2' },
        { scope: 'repo', target: 'acme/app', connectionId: 'a1' },
      ],
    })

    expect(resolveGithubAccount(configured, { owner: 'acme', repo: 'app' }, accounts)).toEqual({
      connectionId: 'a1',
      source: 'repo',
      stale: false,
    })
    expect(resolveGithubAccount(configured, { owner: 'acme', repo: 'web' }, accounts)).toEqual({
      connectionId: 'a2',
      source: 'owner',
      stale: false,
    })
    expect(resolveGithubAccount(configured, { owner: 'other', repo: 'app' }, accounts)).toEqual({
      connectionId: 'a1',
      source: 'default',
      stale: false,
    })
  })

  test('matching ignores case and only uses rules already stored', () => {
    const configured = rules({
      defaultConnectionId: 'a1',
      exceptions: [
        { scope: 'owner', target: 'acme', connectionId: 'a2' },
        { scope: 'repo', target: 'acme/app', connectionId: 'old' },
        { scope: 'repo', target: 'acme/pomar', connectionId: 'a2' },
      ],
    })

    expect(
      resolveGithubAccount(configured, { owner: 'ACME', repo: 'APP' }, accounts),
    ).toMatchObject({ source: 'repo' })
    expect(resolveGithubAccount(configured, { owner: 'Acme', repo: 'Other' }, accounts)).toEqual({
      connectionId: 'a2',
      source: 'owner',
      stale: false,
    })
    expect(resolveGithubAccount(configured, { owner: 'ACME', repo: 'POMAR' }, accounts)).toEqual({
      connectionId: 'a2',
      source: 'repo',
      stale: false,
    })
  })

  test('a stale rule does not fall through and returns stale', () => {
    const configured = rules({
      defaultConnectionId: 'a1',
      exceptions: [
        { scope: 'owner', target: 'acme', connectionId: 'a2' },
        { scope: 'repo', target: 'acme/app', connectionId: 'old' },
      ],
    })

    expect(resolveGithubAccount(configured, { owner: 'acme', repo: 'app' }, accounts)).toEqual({
      connectionId: undefined,
      source: 'repo',
      stale: true,
    })
    expect(
      resolveGithubAccount(
        rules({
          defaultConnectionId: 'a1',
          exceptions: [{ scope: 'owner', target: 'acme', connectionId: 'missing' }],
        }),
        { owner: 'acme', repo: 'app' },
        accounts,
      ),
    ).toEqual({ connectionId: undefined, source: 'owner', stale: true })
  })

  test('a stale default does not use another account', () => {
    expect(
      resolveGithubAccount(rules({ defaultConnectionId: 'old' }), { owner: 'acme' }, accounts),
    ).toEqual({ connectionId: undefined, source: 'default', stale: true })
  })

  test('disabled or absent rules resolve to none', () => {
    expect(
      resolveGithubAccount(rules({ enabled: false }), { owner: 'acme', repo: 'app' }, accounts),
    ).toEqual({ source: 'none', stale: false })
    expect(resolveGithubAccount(null, { owner: 'acme' }, accounts)).toEqual({
      source: 'none',
      stale: false,
    })
    expect(resolveGithubAccount(undefined, {}, accounts)).toEqual({ source: 'none', stale: false })
  })

  test('a target without owner or repo only reaches the default rule', () => {
    const configured = rules({
      defaultConnectionId: 'a2',
      exceptions: [{ scope: 'owner', target: 'acme', connectionId: 'a1' }],
    })

    expect(resolveGithubAccount(configured, {}, accounts)).toEqual({
      connectionId: 'a2',
      source: 'default',
      stale: false,
    })
    expect(resolveGithubAccount(configured, { owner: 'acme' }, accounts)).toEqual({
      connectionId: 'a1',
      source: 'owner',
      stale: false,
    })
  })
})

describe('ruleStatus', () => {
  test('marks each configured rule as ok or stale', () => {
    const configured = rules({
      defaultConnectionId: 'old',
      exceptions: [
        { scope: 'owner', target: 'acme', connectionId: 'a2' },
        { scope: 'repo', target: 'acme/app', connectionId: 'missing' },
      ],
    })

    expect(ruleStatus(configured, accounts)).toEqual({
      default: 'stale',
      exceptions: ['ok', 'stale'],
    })
  })

  test('no default and no rules report null and empty', () => {
    expect(ruleStatus(rules({ defaultConnectionId: null }), accounts)).toEqual({
      default: null,
      exceptions: [],
    })
    expect(ruleStatus(null, accounts)).toEqual({ default: null, exceptions: [] })
  })
})
