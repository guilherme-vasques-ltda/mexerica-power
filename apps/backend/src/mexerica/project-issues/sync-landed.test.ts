import { expect, test } from 'bun:test'

import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'

import { intoDefaultBranch } from './sync-landed'

let base = 'main'

useByosGithub({
  getInstallationToken: async () => ({ token: 'fixture', expiresAt: '2030-01-01T00:00:00Z' }),
})
useGithubHttp({
  githubFetch: async () =>
    Response.json({ merged: true, base: { ref: base, repo: { default_branch: 'main' } } }),
})

test('only a merge into the default branch counts', async () => {
  expect(await intoDefaultBranch(1, 'acme/shop', 1)).toBe(true)
  base = 'release'
  expect(await intoDefaultBranch(1, 'acme/shop', 1)).toBe(false)
})
