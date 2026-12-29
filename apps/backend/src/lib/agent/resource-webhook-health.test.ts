import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { invalidateInstallationToken } from '@/lib/byos/github'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosAccount } from '@/lib/test/doubles/byos-account'
import { useGithubAppAuth } from '@/lib/test/doubles/github-app-auth'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'

import { routeResourceWebhook } from './resource-webhook'

let linked = true
let updates: unknown[][] = []
let requested: string[] = []
let checkConclusion = 'failure'
let mergeableState = 'clean'
let currentHead = 'a'.repeat(40)
let requestedReviewers: { login: string }[] = []
let reviewPages: { user: { login: string }; state: string }[][] = []
const head = 'a'.repeat(40)
const key = 'github/12/34/56'
// Two conversations link the PR; the installation's list now names only the first one's owner.
const kept = new ObjectId()
const linkedBy = (_id: ObjectId, userId: string) => ({
  _id,
  sessionId: _id.toHexString(),
  userId,
  teamId: new ObjectId().toHexString(),
  credentialAccess: { githubInstallationIds: ['12'] },
  linkedResources: [{ id: 'r', key, provider: 'github', integrationId: '12', state: 'merged' }],
})

useAgentDb({
  resourceLinks: () => ({
    find: () => [],
    findOne: async () => null,
    updateMany: async () => ({ modifiedCount: 0 }),
  }),

  agentConversations: () => ({
    // Whether any tag links a PR of the repository, for a status's commit.
    findOne: async () => (linked ? { _id: kept } : null),
    find: () => ({
      async *[Symbol.asyncIterator]() {
        if (!linked) return
        yield linkedBy(kept, 'kept-owner')
        yield linkedBy(new ObjectId(), 'removed-owner')
      },
    }),
    updateMany: async (...args: unknown[]) => {
      updates.push(args)

      return { modifiedCount: 1 }
    },
  }),
})
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useByosAccount({
  findGithubInstallation: async () => ({
    installationId: 12,
    access: { memberAllowList: ['kept-owner'], updatedAt: new Date(), updatedBy: 'admin' },
  }),
})
// No session is woken in these tests.
useThreadQueue({ enqueueResourceTurn: async () => {} })
useGithubAppAuth({ generateAppJwt: () => 'test-jwt' })
useGithubHttp({
  githubFetch: async (url) => {
    requested.push(url.replace(/^https:\/\/api\.github\.com/, ''))
    if (url.includes('/access_tokens'))
      return Response.json({ token: 'test-token', expires_at: '2099-01-01T00:00:00Z' })
    if (url.includes('/check-runs'))
      return Response.json({
        total_count: 2,
        check_runs: [
          { id: 1, name: 'build', status: 'completed', conclusion: 'success' },
          { id: 2, name: 'test', status: 'completed', conclusion: checkConclusion },
        ],
      })
    if (url.includes('/status?per_page=100'))
      return Response.json({ state: 'pending', total_count: 0, statuses: [] })
    if (url.includes('/reviews'))
      return Response.json(reviewPages[Number(new URL(url).searchParams.get('page')) - 1] ?? [])
    // A fork head is on no branch here, so the commit lookup finds no PR.
    if (url.endsWith(`/commits/${head}/pulls`)) return Response.json([])
    if (url.includes('/pulls?state=open'))
      return Response.json([
        { number: 55, state: 'open', head: { sha: 'b'.repeat(40) } },
        { number: 56, state: 'open', head: { sha: head } },
      ])

    return Response.json({
      state: 'open',
      mergeable_state: mergeableState,
      head: { sha: currentHead },
      requested_reviewers: requestedReviewers,
    })
  },
})
beforeEach(() => {
  invalidateInstallationToken(12)
  linked = true
  updates = []
  requested = []
  checkConclusion = 'failure'
  mergeableState = 'clean'
  currentHead = head
  reviewPages = []
  requestedReviewers = []
})

const suite = (conclusion: string) => ({
  installation: { id: 12 },
  repository: { id: 34, full_name: 'acme/app' },
  action: 'completed',
  check_suite: { status: 'completed', conclusion, pull_requests: [{ number: 56 }] },
})
const review = (state: string) => ({ user: { login: 'reviewer' }, state })
const healthUpdate = (health: string | null, blockers = health ? [health] : []) => [
  { _id: { $in: [kept] }, 'linkedResources.key': 'github/12/34/56' },
  {
    $set: {
      'linkedResources.$[resource].health': health,
      'linkedResources.$[resource].pullReview': {
        sha: currentHead,
        observedAt: expect.any(String),
        checksSettled: true,
        ciId: expect.any(String),
        blockers,
      },
    },
  },
  {
    arrayFilters: [
      {
        'resource.key': 'github/12/34/56',
        'resource.pullReview.observedAt': { $not: { $gt: expect.any(String) } },
      },
    ],
  },
]

test('a failed CI run turns a linked PR tag red, only where its integration is still usable', async () => {
  await routeResourceWebhook('check_suite', suite('failure'), 'delivery-1')
  expect(updates).toEqual([healthUpdate('checks_failed')])
  expect(requested).toContain('/repos/acme/app/pulls/56')
  expect(requested).toContain(
    `/repos/acme/app/commits/${'a'.repeat(40)}/check-runs?filter=latest&per_page=100`,
  )
})

test('a green re-run clears it', async () => {
  checkConclusion = 'success'
  await routeResourceWebhook('check_suite', suite('success'), 'delivery-2')
  expect(updates).toEqual([healthUpdate(null)])
})

test('a PR nobody linked costs no GitHub lookups', async () => {
  linked = false
  await routeResourceWebhook('check_suite', suite('failure'), 'delivery-3')
  expect(updates).toEqual([])
  expect(requested).toEqual([])
})

test('a merge stores the state and drops any stale health', async () => {
  await routeResourceWebhook(
    'pull_request',
    {
      installation: { id: 12 },
      repository: { id: 34, full_name: 'acme/app' },
      action: 'closed',
      pull_request: { number: 56, state: 'closed', merged: true },
    },
    'delivery-4',
  )
  expect(updates).toEqual([
    [
      { _id: { $in: [kept] }, 'linkedResources.key': 'github/12/34/56' },
      {
        $set: {
          'linkedResources.$[resource].state': 'merged',
          'linkedResources.$[resource].draft': false,
          'linkedResources.$[resource].health': null,
        },
      },
      { arrayFilters: [{ 'resource.key': 'github/12/34/56' }] },
    ],
  ])
})

test('a fork PR, whose suite lists no PRs, is found from its head commit', async () => {
  const fork = suite('failure')

  await routeResourceWebhook(
    'check_suite',
    { ...fork, check_suite: { ...fork.check_suite, pull_requests: [], head_sha: head } },
    'delivery-5',
  )
  expect(requested).toContain('/repos/acme/app/pulls?state=open&per_page=100&page=1')
  expect(updates).toEqual([healthUpdate('checks_failed')])
})

test('an approval past the first page of reviews clears requested changes', async () => {
  checkConclusion = 'success'
  reviewPages = [Array.from({ length: 100 }, () => review('CHANGES_REQUESTED'))]
  await routeResourceWebhook('check_suite', suite('success'), 'delivery-6')
  expect(updates).toEqual([healthUpdate('changes_requested')])

  updates = []
  reviewPages.push([review('APPROVED')])
  await routeResourceWebhook('check_suite', suite('success'), 'delivery-7')
  expect(updates).toEqual([healthUpdate(null)])
  expect(requested).toContain('/repos/acme/app/pulls/56/reviews?per_page=100&page=2')
})

test('stores all blockers together and removes each one as it resolves', async () => {
  mergeableState = 'dirty'
  reviewPages = [[review('CHANGES_REQUESTED')]]
  await routeResourceWebhook('check_suite', suite('failure'), 'delivery-8')
  expect(updates.pop()).toEqual(
    healthUpdate('checks_failed', ['checks_failed', 'changes_requested', 'conflict']),
  )

  checkConclusion = 'success'
  await routeResourceWebhook('check_suite', suite('success'), 'delivery-9')
  expect(updates.pop()).toEqual(
    healthUpdate('changes_requested', ['changes_requested', 'conflict']),
  )

  reviewPages[0]!.push(review('APPROVED'))
  await routeResourceWebhook('check_suite', suite('success'), 'delivery-10')
  expect(updates.pop()).toEqual(healthUpdate('conflict'))

  mergeableState = 'clean'
  await routeResourceWebhook('check_suite', suite('success'), 'delivery-11')
  expect(updates.pop()).toEqual(healthUpdate(null))
})

test('asking the same reviewer again does not clear that reviewer’s change request', async () => {
  checkConclusion = 'success'
  requestedReviewers = [{ login: 'reviewer' }]
  reviewPages = [[review('CHANGES_REQUESTED')]]
  await routeResourceWebhook('check_suite', suite('success'), 'repeat-review')
  expect(updates.pop()).toEqual(healthUpdate('changes_requested'))

  reviewPages[0]!.push(review('APPROVED'))
  await routeResourceWebhook('check_suite', suite('success'), 'review-approved')
  expect(updates.pop()).toEqual(healthUpdate(null))
})
