import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { agentConversations, resourceLinks } from '@/lib/agent/db'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { teams, users } from '@/lib/identity/shared'
import { projects } from '@/mexerica/projects/store'
import { personalCredentials, teamByosBindings } from '@/models'
import { emptyTeamByosBindings } from '@/models/team'

import { sealKey } from './seal'
import { linearGrants, linearItemLinks, linearKeys, tokenContext } from './store'

import type { LinearFetch } from './api'
import type { Owner } from './connections'
import type { TaskPreviewInput } from './task-contract'

const fixtureIds: { team: ObjectId; people: ObjectId[]; botId: string }[] = []

export async function cleanTaskFixtures() {
  const ids = fixtureIds.splice(0)

  if (ids.length === 0) return
  const teamIds = ids.map(({ team }) => team)
  const people = ids.flatMap((fixture) => fixture.people)
  const userIds = people.map((person) => person.toHexString())
  const teamsIn = { $in: teamIds.map((team) => team.toHexString()) }
  const scope = {
    $or: [{ teamId: teamsIn }, { parentSessionId: { $in: ids.map((id) => id.botId) } }],
  }
  const sessions = await agentConversations().find(scope).toArray()

  for (const { userId, sessionId } of sessions) localQueues.delete(pendingKey(userId, sessionId))
  await Promise.all([
    agentConversations().deleteMany(scope),
    resourceLinks().deleteMany({ teamId: teamsIn }),
    projects().deleteMany({ teamId: teamsIn }),
    linearItemLinks().deleteMany({ teamId: teamsIn }),
    linearGrants().deleteMany({ teamId: teamsIn }),
    linearKeys().deleteMany({ teamId: teamsIn }),
    personalCredentials().deleteMany({ userId: { $in: userIds } }),
    teamByosBindings().deleteMany({ _id: { $in: teamIds } }),
    teams().deleteMany({ _id: { $in: teamIds } }),
    users().deleteMany({ _id: { $in: people } }),
  ])
}

export async function taskFixture() {
  const team = new ObjectId()
  const person = new ObjectId()
  const peer = new ObjectId()
  const binding = new ObjectId()
  const key = new ObjectId()
  const oauth = new ObjectId()
  const owner: Owner = {
    teamId: team.toHexString(),
    userId: person.toHexString(),
    membership: 0,
    teamRole: 'EDITOR',
  }
  const token = 'lin_api_synthetic_person'
  const oauthToken = 'synthetic_oauth_person'
  const orgId = randomUUID()
  const viewerId = randomUUID()
  const issueTeam = randomUUID()
  const projectId = randomUUID()
  const hiddenProject = randomUUID()
  const botId = randomUUID()
  const foreignBotId = randomUUID()
  const now = new Date()
  const project = {
    _id: projectId,
    name: 'Project',
    folder: 'project',
    teamId: owner.teamId,
    repos: [],
    createdBy: owner.userId,
    visibility: 'team' as const,
    memberIds: [],
    instructions: '',
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }
  const bot = {
    sessionId: botId,
    title: 'Bot',
    createdAt: now,
    lastActiveAt: now,
    firstMessage: '',
    messageCount: 0,
    userId: owner.userId,
    teamId: owner.teamId,
    generalAccess: 'none' as const,
    avatar: 'test-avatar',
    agentRuntime: 'claude-code' as const,
    runtimeId: 'development-claude-code',
  }
  const issue = {
    id: randomUUID(),
    identifier: 'TST-17',
    url: 'https://linear.app/sample/issue/TST-17/private-title?private-query',
    title: 'Private issue title',
    description: 'Private issue description',
    team: { id: issueTeam },
    state: { id: randomUUID(), name: 'Todo', type: 'unstarted' },
    assignee: null as { id: string } | null,
  }
  const states = [
    { id: randomUUID(), type: 'started', position: 4 },
    { id: randomUUID(), type: 'started', position: 1 },
  ]

  fixtureIds.push({ team, people: [person, peer], botId })
  await Promise.all([
    users().insertMany(
      [person, peer].map((_id) => ({
        _id,
        name: 'Test member',
        username: `fixture-${_id.toHexString()}`,
        email: `fixture-${_id.toHexString()}@example.invalid`,
        avatarURL: '',
        language: 'en',
        createdAt: now,
        updatedAt: now,
      })),
    ),
    teams().insertOne({
      _id: team,
      name: 'Team',
      avatarUrl: '',
      ownerID: person,
      contactEmails: [],
      members: [person, peer].map((userId) => ({ userId, role: 'EDITOR', joinedAt: now })),
      createdAt: now,
      updatedAt: now,
    }),
    agentConversations().insertMany([
      bot,
      { ...bot, sessionId: foreignBotId, userId: peer.toHexString() },
    ]),
    projects().insertMany([
      project,
      {
        ...project,
        _id: hiddenProject,
        folder: 'hidden',
        createdBy: peer.toHexString(),
        visibility: 'private',
      },
    ]),
    teamByosBindings().insertOne({
      ...emptyTeamByosBindings(),
      _id: team,
      updatedAt: now,
      linearWorkspaces: [
        {
          id: binding,
          label: 'Linear',
          workspaceId: orgId,
          workspaceName: 'Sample',
          organizationUrlKey: 'sample',
          accountId: randomUUID(),
          accountName: null,
          scope: 'read,write',
          encryptedAccessToken: encryptLinearSecret('synthetic_workspace_never_used'),
          createdAt: now,
        },
      ],
    }),
    linearKeys().insertOne({
      _id: key,
      teamId: owner.teamId,
      userId: owner.userId,
      membership: 0,
      linearUser: viewerId,
      linearName: 'Test viewer',
      organizationId: orgId,
      organizationName: 'Sample',
      organizationUrlKey: 'sample',
      name: 'Personal',
      token: sealKey(token, tokenContext({ _id: key })),
      tokenTail: 'rson',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    }),
    personalCredentials().insertOne({
      _id: oauth,
      userId: owner.userId,
      provider: 'linear',
      providerUserId: viewerId,
      login: 'Test viewer',
      workspaceId: orgId,
      encryptedAccessToken: encryptLinearSecret(oauthToken),
      encryptedRefreshToken: null,
      accessTokenExpiresAt: new Date(now.getTime() + 3600_000),
      createdAt: now,
      updatedAt: now,
    }),
  ])

  let viewer = viewerId
  let organization = orgId
  let readable = true
  let mutate: (() => Promise<Response>) | undefined
  const inputs: Record<string, unknown>[] = []
  const queries: { name: string; variables: Record<string, unknown> }[] = []
  const json = (data: unknown) => Response.json({ data })
  const fetch: LinearFetch = async (_url, request) => {
    const authorization = new Headers(request.headers).get('authorization')

    if (authorization !== token && authorization !== `Bearer ${oauthToken}`)
      return new Response(null, { status: 401 })
    if (typeof request.body !== 'string') return new Response(null, { status: 400 })
    const { query, variables } = JSON.parse(request.body) as {
      query: string
      variables: Record<string, unknown>
    }
    const name = /\b(?:query|mutation) (\w+)/u.exec(query)?.[1] ?? ''

    queries.push({ name, variables })
    if (name === 'LinearTaskIssue') {
      const id = variables.id

      return json({
        viewer: { id: viewer },
        organization: { id: organization },
        issue: readable && (id === issue.id || id === issue.identifier) ? issue : null,
      })
    }
    if (name === 'LinearTaskStartedStates') return json({ team: { states: { nodes: states } } })
    if (name === 'LinearTaskStartIssue') {
      inputs.push(variables)
      if (mutate) return mutate()

      return json({ issueUpdate: { success: true } })
    }

    return new Response(null, { status: 400 })
  }
  const source: TaskPreviewInput = {
    accountId: `key:${key.toHexString()}`,
    bindingId: binding.toHexString(),
    identifier: issue.identifier,
  }

  return {
    owner,
    source,
    projectId,
    hiddenProject,
    botId,
    foreignBotId,
    peer,
    issue,
    orgId,
    viewerId,
    oauthAccountId: `oauth:${oauth.toHexString()}`,
    inputs,
    states,
    queries,
    fetch,
    hideIssue: () => {
      readable = false
    },
    replaceViewer: () => {
      viewer = randomUUID()
    },
    replaceOrganization: () => {
      organization = randomUUID()
    },
    onMutation: (answer: () => Promise<Response>) => {
      mutate = answer
    },
  }
}
