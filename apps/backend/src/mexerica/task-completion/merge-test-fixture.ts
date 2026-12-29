import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { resourceLinks } from '@/lib/agent/db/resource-links'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { routeResourceWebhook } from '@/lib/agent/resource-webhook'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { createConversationLifecycleRoutes } from '@/mexerica/conversation-lifecycle/routes'
import { loops } from '@/mexerica/loops/store'
import { teamByosBindings, userTeamSidebarFavorites } from '@/models'

import { taskCompletionListing } from './list'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SessionResource } from '@/lib/agent/session-resources'

const team = new ObjectId()
const owner = new ObjectId()
const member = new ObjectId()
const outsider = new ObjectId()
const teamId = team.toHexString()
const userId = owner.toHexString()
const memberId = member.toHexString()
const mergedAt = new Date(Date.now() - 5_000).toISOString()
const old = new Date(Date.parse(mergedAt) - 10 * 86_400_000)
const pull: SessionResource = {
  id: randomUUID(),
  key: 'github/12/34/56',
  provider: 'github',
  integrationId: '12',
  resourceId: '34/56',
  repository: 'acme/example',
  number: 56,
  title: 'Changes',
  url: 'https://github.com/acme/example/pull/56',
  state: 'merged',
  mergedAt,
  linkedAt: old.toISOString(),
}

const delivery = {
  action: 'closed',
  sender: { type: 'Bot', login: 'fixture-app[bot]' },
  installation: { id: 12 },
  repository: { id: 34, full_name: 'acme/example' },
  pull_request: { number: 56, state: 'closed', merged: true, merged_at: mergedAt },
}

const github = {
  state: 'closed',
  merged: true,
  draft: false,
  merged_at: mergedAt,
  head: { sha: 'a'.repeat(40) },
  base: { repo: { id: 34 } },
  requested_reviewers: [] as unknown[],
  requested_teams: [] as unknown[],
}

type FixtureCheck = {
  id: number
  name: string
  status: string
  conclusion: string | null
  check_suite?: { id: number }
}

let answer = github
let checks: FixtureCheck[] = []
let limited = false
let duringVerification: (() => Promise<unknown>) | undefined

async function task(overrides: Partial<AgentConversation> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    teamId,
    sessionId,
    userId,
    participantIds: [memberId],
    firstMessage: '',
    title: 'Task',
    createdAt: old,
    lastActiveAt: old,
    messageCount: 1,
    credentialAccess: { githubInstallationIds: ['12'] } as AgentConversation['credentialAccess'],
    linkedResources: [{ ...pull, state: 'open' }],
    ...overrides,
  })

  return sessionId
}

const get = (sessionId: string) => agentConversations().findOne({ sessionId })
const deliver = (human = false) =>
  routeResourceWebhook(
    'pull_request',
    human ? { ...delivery, sender: { type: 'User', login: 'member-fixture' } } : delivery,
    'delivery-fixture',
  )
const list = async (
  viewer: string,
  lifecycle: 'active' | 'settled',
  scope: 'mine' | 'shared' = 'mine',
) =>
  (
    await getConversations(viewer, {
      teamId,
      lifecycle,
      scope,
      archived: 'exclude',
      taskCompletion: taskCompletionListing,
    })
  ).conversations.map(({ sessionId }) => sessionId)

const app = new Hono<{ Variables: { userId: string } }>()

app.use('*', async (c, next) => {
  c.set('userId', c.req.header('viewer') ?? '')
  await next()
})
app.route(
  '/',
  createConversationLifecycleRoutes(async () => teamId),
)
app.onError((error, c) => c.json({}, 'status' in error && error.status === 404 ? 404 : 400))
const route = (sessionId: string, viewer: string, body?: unknown) =>
  app.request(`/conversations/${sessionId}/lifecycle?taskCompletion=true`, {
    method: body ? 'PUT' : 'GET',
    headers: { viewer },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

export function prepareFixture() {
  useByosGithub({
    getInstallationToken: async () => ({ token: 'fixture', expiresAt: '2030-01-01T00:00:00Z' }),
  })
  useGithubHttp({
    githubFetch: async (url) => {
      if (limited) return new Response('', { status: 429 })
      if (url.includes('/reviews')) return Response.json([])
      if (url.endsWith('/status')) return Response.json({ total_count: 0 })
      if (url.includes('/check-runs')) {
        await duringVerification?.()

        return Response.json({ total_count: checks.length, check_runs: checks })
      }

      return Response.json(answer)
    },
  })
  const slug = config.byos.github.appSlug

  beforeAll(async () => {
    await connectDb()
    config.byos.github.appSlug = 'fixture-app'
    await users().insertMany(
      [owner, member, outsider].map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.invalid`,
        name: 'Example',
        username: _id.toHexString(),
        avatarURL: '',
        language: 'en',
        createdAt: old,
        updatedAt: old,
      })),
    )
    await teams().insertOne({
      _id: team,
      ownerID: owner,
      name: 'Example',
      avatarUrl: '',
      contactEmails: [],
      allowedEmailDomains: [],
      createdAt: old,
      updatedAt: old,
      members: [owner, member, outsider].map((id) => ({
        userId: id,
        role: 'EDITOR',
        joinedAt: old,
      })),
    })
    await teamByosBindings().updateOne(
      { _id: team },
      {
        $set: {
          githubInstallations: [
            {
              id: new ObjectId(),
              installationId: 12,
              accountLogin: 'acme',
              accountId: 34,
              accountType: 'Organization',
              targetType: 'selected',
              createdAt: old,
            },
          ],
        },
      },
      { upsert: true },
    )
  })

  beforeEach(async () => {
    await clearMessages()
    await agentConversations().deleteMany({ teamId })
    await resourceLinks().deleteMany({ teamId })
    await loops().deleteMany({ teamId })
    await userTeamSidebarFavorites().deleteMany({ teamId: team })
    await users().updateMany({ _id: { $in: [owner, member] } }, { $unset: { taskCompletion: '' } })
    answer = github
    checks = []
    limited = false
    duringVerification = undefined
  })

  afterAll(async () => {
    config.byos.github.appSlug = slug
    await clearMessages()
    await agentConversations().deleteMany({ teamId })
    await resourceLinks().deleteMany({ teamId })
    await loops().deleteMany({ teamId })
    await userTeamSidebarFavorites().deleteMany({ teamId: team })
    await teams().deleteOne({ _id: team })
    await users().deleteMany({ _id: { $in: [owner, member, outsider] } })
    await teamByosBindings().deleteOne({ _id: team })
    await closeDb()
  })
}

async function clearMessages() {
  const sessions = await agentConversations().distinct('sessionId', { teamId })

  await agentMessages().deleteMany({ sessionId: { $in: sessions } })
}

export {
  team,
  owner,
  member,
  outsider,
  teamId,
  userId,
  memberId,
  mergedAt,
  old,
  pull,
  github,
  task,
  get,
  deliver,
  list,
  route,
}

export const mergeVerification = {
  set answer(value: typeof github) {
    answer = value
  },
  set failedChecks(value: boolean) {
    checks = value ? [{ id: 1, name: 'CI', status: 'completed', conclusion: 'failure' }] : []
  },
  set limited(value: boolean) {
    limited = value
  },
  set checks(value: FixtureCheck[]) {
    checks = value
  },
  set duringVerification(value: typeof duringVerification) {
    duringVerification = value
  },
}
