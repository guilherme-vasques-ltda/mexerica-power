import { beforeEach, expect, test } from 'bun:test'

import { useGithubAppAuth } from '@/lib/test/doubles/github-app-auth'
import { useGithubHttp } from '@/lib/test/doubles/github-http'

import { getInstallationToken, invalidateInstallationToken } from './github'

const INSTALLATION = 4_242
const read = { contents: 'read' }
let sent: unknown[] = []

useGithubAppAuth({ generateAppJwt: () => 'test-jwt' })
useGithubHttp({
  githubFetch: (_url: string, init?: RequestInit) => {
    sent.push(typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null)

    return Promise.resolve(
      Response.json({
        token: `ghs_${String(sent.length)}`,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    )
  },
})
beforeEach(() => {
  sent = []
  invalidateInstallationToken(INSTALLATION)
})

const limited = (projectId: string, repositoryIds: number[]) =>
  getInstallationToken(INSTALLATION, read, { projectId, repositoryIds })

test('asks GitHub for the listed repositories only, and reuses the key for the same list', async () => {
  const first = await limited('a', [2, 1, 2])

  expect(sent).toEqual([{ permissions: read, repository_ids: [1, 2] }])
  expect((await limited('a', [1, 2])).token).toBe(first.token)
  expect(sent).toHaveLength(1)
})

test('two projects asking at once never share a key, nor does the unlimited one', async () => {
  const tokens = await Promise.all([
    limited('a', [1]),
    limited('b', [1]),
    limited('a', [1, 2]),
    getInstallationToken(INSTALLATION, read),
    getInstallationToken(INSTALLATION),
  ])

  expect(new Set(tokens.map((item) => item.token)).size).toBe(5)
  expect(sent).toHaveLength(5)
})

test('an empty list never reaches GitHub, which would read it as every repository', async () => {
  await expect(limited('a', [])).rejects.toThrow()
  expect(sent).toEqual([])
})

test('disconnecting drops the limited keys too', async () => {
  const before = await limited('a', [1])

  invalidateInstallationToken(INSTALLATION)
  expect((await limited('a', [1])).token).not.toBe(before.token)
})
