import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { bitbucket as provider } from './bitbucket'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('Bitbucket Cloud routes only selected actions as writes', () => {
  expect(run('listBitbucketWorkspaces')).toEqual({ allowed: true, calls: 1 })
  for (const name of ['createBitbucketRepoPullRequest', 'createBitbucketRepoPullRequestTask']) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
    expect(run(name, {}, ['read:bitbucket:agent-interface']).allowed).toBe(false)
  }
  for (const name of [
    'mergeBitbucketRepoPullRequest',
    'approveBitbucketRepoPullRequest',
    'createBitbucketRepoCommit',
    'executeTool',
  ])
    expect(run(name).allowed).toBe(false)
  expect(provider.endpoint).toEndWith('?tools=all')
  expect(
    provider.scopes.some((scope) => scope.includes('jira') || scope.includes('confluence')),
  ).toBe(false)
})
