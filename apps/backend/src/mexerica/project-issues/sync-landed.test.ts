// The proof that a pull request landed: merged into the default branch, whatever its checks say.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { teamByosBindings } from '@/models'

import { pullLanded } from './sync-landed'
import { pull } from './sync.harness.fixture'

const team = new ObjectId()
const owner = new ObjectId()
let base = 'main'
let repository = 2

useByosGithub({
  getInstallationToken: async () => ({ token: 'fixture', expiresAt: '2030-01-01T00:00:00Z' }),
})
useGithubHttp({
  githubFetch: async (url) => {
    if (url.includes('/check-runs'))
      return Response.json({
        total_count: 1,
        check_runs: [{ id: 1, name: 'advice', status: 'completed', conclusion: 'failure' }],
      })
    if (url.includes('/reviews')) return Response.json([])

    return Response.json({
      state: 'closed',
      merged: true,
      draft: false,
      merged_at: '2026-12-19T18:00:00.000Z',
      head: { sha: 'a'.repeat(40) },
      base: { ref: base, repo: { id: repository, default_branch: 'main' } },
      requested_reviewers: [{}],
      requested_teams: [],
    })
  },
})

const row = {
  teamId: team.toHexString(),
  userId: owner.toHexString(),
  sessionId: 'landed',
  credentialAccess: { githubInstallationIds: ['1'] },
} as never

const run = test.skipIf(!process.env.TEST_MONGODB_URI)

beforeAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  if (
    config.mongoUri !== process.env.TEST_MONGODB_URI ||
    !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
  )
    throw new Error('Use an isolated nuphos_test database')
  await connectDb()
  await teams().insertOne({
    _id: team,
    name: 'Team',
    avatarUrl: '',
    ownerID: owner,
    contactEmails: [],
    members: [{ userId: owner, role: 'EDITOR', joinedAt: new Date() }],
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
  await teamByosBindings().updateOne(
    { _id: team },
    {
      $set: {
        githubInstallations: [
          {
            id: new ObjectId(),
            installationId: 1,
            accountLogin: 'acme',
            accountId: 2,
            accountType: 'Organization',
            targetType: 'selected',
            createdAt: new Date(),
          },
        ],
      },
    },
    { upsert: true },
  )
})

afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await teams().deleteOne({ _id: team })
  await teamByosBindings().deleteOne({ _id: team })
  await closeDb()
})

run('merged into the default branch lands, with a red check and a reviewer asked', async () => {
  expect(await pullLanded(row, pull(1, 'merged'))).toBe(true)
  base = 'release'
  expect(await pullLanded(row, pull(1, 'merged'))).toBe(false)
  base = 'main'
  repository = 3
  expect(await pullLanded(row, pull(1, 'merged'))).toBe(false)
})

run('a pull request that cannot be told has not landed', async () => {
  repository = 2
  expect(await pullLanded(row, { ...pull(1, 'merged'), provider: 'gitlab' })).toBe(false)
  expect(await pullLanded(row, pull(1, 'open'))).toBe(false)
  expect(await pullLanded(row, { ...pull(1, 'merged'), integrationId: '9' })).toBe(false)
})
