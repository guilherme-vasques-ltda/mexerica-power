// What a Bot made on `POST /agent/bots` may use, by who makes it. Real MongoDB, the real auth
// middleware and credential defaults. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { mongoConnectionPolicyStore } from '@/mexerica/connection-policy-store'
import { moveBot } from '@/mexerica/projects/conversation'
import { projectIdOf } from '@/mexerica/projects/github-scope'
import { projectLimits } from '@/mexerica/projects/held-limit'
import { agent } from '@/routes/agent'

import type { AgentCredentialAccess } from '@/lib/agent/db/credential-access'

useConversationChatRoute({
  resolveNewConversationRuntime: async () => ({ agentRuntime: 'claude-code' }),
})

const id = () => new ObjectId().toHexString()
const owner = id()
const mate = id()
const teamId = id()
const otherTeam = id()
const people = [owner, mate]
const now = new Date()
const account = id()
const connection = `composio:${id()}`

const partial: AgentCredentialAccess = {
  ...noConversationCredentials(owner),
  linearWorkspaceIds: [account],
  deviceIds: ['one-computer'],
}
const all: AgentCredentialAccess = {
  ...noConversationCredentials(owner),
  allCredentials: true,
  allDevices: true,
}

const app = new Hono().route('/agent', agent).onError(errorHandler)

async function maker(credentialAccess?: AgentCredentialAccess, extra: object = {}) {
  const sessionId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: 'Maker',
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    avatar: 'codaba',
    ...(credentialAccess ? { credentialAccess } : {}),
    ...extra,
  } as never)

  return sessionId
}

const post = (token: string, team = teamId) =>
  app.request(`/agent/bots?teamId=${team}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Made' }),
  })

async function make(token: string, team = teamId) {
  const response = await post(token, team)

  expect(response.status).toBe(201)
  const { sessionId } = (await response.json()) as { sessionId: string }

  return {
    sessionId,
    access: (await agentConversations().findOne({ sessionId }))?.credentialAccess,
  }
}

/** Nothing at all: an empty list for every connector, as a missing one can mean the whole team's. */
const nothing = (userId = owner) => {
  const { updatedAt: _, ...empty } = noConversationCredentials(userId)

  return empty
}

const run = (sessionId?: string, userId = owner) => signNuphosToken(userId, 600, sessionId)

describe.skipIf(!process.env.TEST_MONGODB_URI)('what a new Bot may use', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await users().insertMany(
      people.map((userId) => ({
        _id: new ObjectId(userId),
        name: userId,
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await teams().insertMany(
      [teamId, otherTeam].map((team) => ({
        _id: new ObjectId(team),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(owner),
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: people.map((userId) => ({
          userId: new ObjectId(userId),
          role: 'EDITOR' as const,
          joinedAt: now,
        })),
      })),
    )
  })

  afterEach(async () => {
    await projectLimits().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId: { $in: [teamId, otherTeam] } })
  })

  afterAll(async () => {
    await users().deleteMany({ _id: { $in: people.map((userId) => new ObjectId(userId)) } })
    await teams().deleteMany({
      _id: { $in: [teamId, otherTeam].map((team) => new ObjectId(team)) },
    })
    await userSessions().deleteMany({ userId: owner })
    await cliTokens().deleteMany({ userId: owner })
    await closeDb()
  })

  test('a person gets everything they may use, signed in or with their own CLI token', async () => {
    const personal = await mintCliToken({ kind: 'personal', userId: owner, name: 'cli' })

    for (const token of [await createUserSession(owner), personal.token])
      expect((await make(token)).access).toMatchObject({ allCredentials: true, allDevices: true })
  })

  test('an agent with no stored selection makes a Bot with none stored either', async () => {
    expect((await make(run(await maker()))).access).toBeUndefined()
  })

  test('an agent whose selection is empty makes a Bot with an empty one', async () => {
    const empty = noConversationCredentials(owner)

    expect((await make(run(await maker(empty)))).access).toEqual(empty)
  })

  test('an agent with part of the access passes on that part, with its connection choices', async () => {
    const sessionId = await maker(partial)
    const pair = { teamId, connection }

    await mongoConnectionPolicyStore.save(
      { ...pair, botId: sessionId },
      { mode: 'none', effects: [] },
      0,
      owner,
    )
    const made = await make(run(sessionId))

    expect(made.access).toEqual(partial)
    expect(await mongoConnectionPolicyStore.read({ ...pair, botId: made.sessionId })).toMatchObject(
      {
        mode: 'none',
      },
    )
  })

  test("a Task passes on its Bot's selection, not one of its own", async () => {
    const parentSessionId = await maker(partial)
    const task = await maker(all, { parentSessionId, avatar: undefined })

    expect((await make(run(task))).access).toEqual(partial)
  })

  test('what an agent of a project makes is held to that project, and is not in it', async () => {
    const bot = await maker(partial, { mexericaProjectId: 'p1' })
    const task = await maker(undefined, {
      parentSessionId: bot,
      avatar: undefined,
      mexericaProjectId: 'p2',
    })
    const first = (await make(run(bot))).sessionId
    const projects = []

    for (const by of [first, task])
      projects.push((await projectIdOf((await make(run(by))).sessionId))?.projectId)
    expect(projects).toEqual(['p1', 'p2'])
    expect(await agentConversations().findOne({ sessionId: first })).not.toHaveProperty(
      'mexericaProjectId',
    )
    expect(await projectIdOf((await make(run(await maker(partial)))).sessionId)).toBeNull()
    await moveBot({ sessionId: first, teamId, userId: owner, projectId: null })
    expect(await projectIdOf(first)).toBeNull()
  })

  test('an agent with everything passes on everything', async () => {
    expect((await make(run(await maker(all)))).access).toEqual(all)
  })

  test('a token that names no conversation, or one that is gone, makes a Bot with nothing', async () => {
    const key = await mintCliToken({ kind: 'agent', userId: owner, teamId, name: 'key' })

    for (const token of [run(), run(crypto.randomUUID()), key.token])
      expect((await make(token)).access).toMatchObject(nothing())
  })

  test("neither the token a turn is handed nor a Bot's own token makes a Bot here", async () => {
    const sessionId = await maker(all)
    const turn = await mintPreviewMcpToken({
      userId: owner,
      sessionId,
      teamId,
      apiOrigin: 'https://api.example.invalid',
    })
    const bound = await mintCliToken({
      kind: 'agent',
      userId: owner,
      teamId,
      botSessionId: sessionId,
      name: 'bound',
    })

    expect((await post(turn)).status).toBe(401)
    expect((await post(bound.token)).status).toBe(403)
    expect(await agentConversations().countDocuments({ teamId })).toBe(1)
  })

  test('a selection is not carried to another person or another team', async () => {
    const sessionId = await maker(all)

    expect((await make(run(sessionId, mate))).access).toMatchObject(nothing(mate))
    expect((await make(run(sessionId), otherTeam)).access).toMatchObject(nothing())
  })
})
