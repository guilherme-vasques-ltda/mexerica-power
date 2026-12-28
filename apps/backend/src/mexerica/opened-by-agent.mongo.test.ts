// What a conversation may use when an agent opens it, and still when it is made a Bot. Real MongoDB,
// auth and credential defaults; no runtime. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { useChatPreviewTurn } from '@/lib/test/doubles/chat-preview-turn'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { real as options, useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { botPacks, mongoPackStore } from '@/mexerica/bot-packs/store'
import { mongoConnectionPolicyStore } from '@/mexerica/connection-policy-store'
import { accountsOpenTo, keepAccounts, keptAccounts } from '@/mexerica/official-mcp/kept-accounts'
import { projectIdOf } from '@/mexerica/projects/github-scope'
import { projectLimits } from '@/mexerica/projects/held-limit'
import { agent } from '@/routes/agent'
import { mcp } from '@/routes/mcp'

import type { AgentCredentialAccess } from '@/lib/agent/db/credential-access'

const id = () => new ObjectId().toHexString()
const owner = id()
const teamId = id()
const workspace = id()
const connection = `composio:${id()}`
const now = new Date()
let prompts = 0

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: (() =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: { url: 'wss://agent.invalid/acp', authKey: 'k' },
    })) as never,
})
useChatPreviewTurn({
  runClaudeCodePreviewChatTurn: (() => {
    prompts++

    return Promise.resolve()
  }) as never,
})
useConversationTurn({
  startConversationTurn: (() => Promise.resolve({ run: Promise.resolve() })) as never,
})
useCredentialOptions({
  getAgentCredentialOptions: () =>
    Promise.resolve(
      new Proxy({} as Awaited<ReturnType<typeof options.getAgentCredentialOptions>>, {
        get: (_target, key) => {
          if (key === 'then') return undefined

          return key === 'linearWorkspaces' ? [{ workspaceId: workspace, name: 'w' }] : []
        },
      }),
    ),
})

const empty = noConversationCredentials(owner)
const partial: AgentCredentialAccess = { ...empty, linearWorkspaceIds: [workspace] }
const all: AgentCredentialAccess = { ...empty, allCredentials: true, allDevices: true }

const app = new Hono().route('/agent', agent).route('/mcp', mcp).onError(errorHandler)

function call(token: string, path: string, body: object, method = 'POST') {
  return app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const stored = (sessionId: string) => agentConversations().findOne({ sessionId })

async function conversation(credentialAccess?: AgentCredentialAccess) {
  const sessionId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: 'Opener',
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    agentRuntime: 'claude-code',
    ...(credentialAccess ? { credentialAccess } : {}),
  } as never)

  return sessionId
}

const message = () => ({
  id: crypto.randomUUID(),
  role: 'user',
  parts: [{ type: 'text', text: 'hello' }],
})

async function chat(token: string, sessionId: string, extra: object = {}) {
  const response = await call(token, `/agent/chat?teamId=${teamId}`, {
    id: sessionId,
    teamId,
    messages: [message()],
    ...extra,
  })

  expect(response.status).toBe(200)
  await response.body?.cancel()
}

async function ask(token: string, args: object = {}) {
  const response = await call(token, '/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'nuphos_ask', arguments: { prompt: 'hello', team_id: teamId, ...args } },
  })
  const { result } = (await response.json()) as {
    result: {
      isError?: boolean
      structuredContent?: { session_id: string }
      content: { text: string }[]
    }
  }

  expect(result.isError).toBeFalsy()

  return (
    result.structuredContent ?? (JSON.parse(result.content[0]!.text) as { session_id: string })
  ).session_id
}

/** Every way an agent opens a conversation of its own. */
const openers: [string, (token: string) => Promise<string>][] = [
  ['nuphos_ask', (token) => ask(token)],
  [
    '/agent/chat',
    async (token) => {
      const sessionId = crypto.randomUUID()

      await chat(token, sessionId, { credentialAccess: { allCredentials: true, allDevices: true } })

      return sessionId
    },
  ],
  [
    'an imported transcript',
    async (token) => {
      const sessionId = crypto.randomUUID()
      const response = await call(
        token,
        `/agent/conversations/${sessionId}/transcript?teamId=${teamId}`,
        { import: true, agentRuntime: 'claude-code', messages: [message()] },
        'PUT',
      )

      expect(response.status).toBe(200)

      return sessionId
    },
  ],
]

/** The selection a conversation has, then the one it has as a Bot. */
async function throughBot(token: string, sessionId: string) {
  const before = (await stored(sessionId))?.credentialAccess
  const response = await call(token, `/agent/conversations/${sessionId}/bot?teamId=${teamId}`, {})

  expect(response.status).toBe(200)
  const bot = await stored(sessionId)

  expect(bot?.avatar).toBeTruthy()
  expect(bot?.credentialAccess).toEqual(before)

  return before
}

const run = (sessionId?: string) => signNuphosToken(owner, 600, sessionId)

describe.skipIf(!process.env.TEST_MONGODB_URI)('a conversation an agent opens', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Set MONGODB_URI to TEST_MONGODB_URI and MONGODB_DB to a test database')
    await connectDb()
    await users().insertOne({
      _id: new ObjectId(owner),
      name: owner,
      username: owner,
      email: `${owner}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [{ userId: new ObjectId(owner), role: 'EDITOR', joinedAt: now }],
    })
  })

  afterEach(async () => {
    await agentConversations().deleteMany({ teamId })
  })

  afterAll(async () => {
    await users().deleteMany({ _id: new ObjectId(owner) })
    await teams().deleteMany({ _id: new ObjectId(teamId) })
    await userSessions().deleteMany({ userId: owner })
    await cliTokens().deleteMany({ userId: owner })
    await botPacks().deleteMany({ teamId })
    await keptAccounts().deleteMany({ teamId })
    await projectLimits().deleteMany({ teamId })
    await closeDb()
  })

  describe.each(openers)('by %s', (_how, open) => {
    test.each([
      ['everything', all],
      ['a part', partial],
      ['nothing', empty],
    ])('has what its opener has: %s', async (_what, access) => {
      const token = run(await conversation(access))

      expect(await throughBot(token, await open(token))).toEqual(access)
    })

    test('stores no selection when its opener stores none', async () => {
      const token = run(await conversation())

      expect(await throughBot(token, await open(token))).toBeUndefined()
    })

    test('stores an empty selection when no conversation is behind the token', async () => {
      const key = await mintCliToken({ kind: 'agent', userId: owner, teamId, name: 'key' })
      const { updatedAt: _, ...nothing } = empty

      for (const token of [key.token, run(), run(crypto.randomUUID())])
        expect(await throughBot(token, await open(token))).toMatchObject(nothing)
    })

    test("carries its opener's connection choices", async () => {
      const opener = await conversation(all)

      await mongoConnectionPolicyStore.save(
        { teamId, connection, botId: opener },
        { mode: 'none', effects: [] },
        0,
        owner,
      )
      const sessionId = await open(run(opener))

      expect(
        await mongoConnectionPolicyStore.read({ teamId, connection, botId: sessionId }),
      ).toMatchObject({ mode: 'none' })
    })

    test("is held to its opener's project, and is not in it", async () => {
      const opener = await conversation(all)

      await agentConversations().updateOne(
        { sessionId: opener },
        { $set: { mexericaProjectId: 'p1' } },
      )
      const sessionId = await open(run(opener))

      expect((await projectIdOf(sessionId))?.projectId).toBe('p1')
      expect(await stored(sessionId)).not.toHaveProperty('mexericaProjectId')
    })

    test("has its opener's packs and official accounts, and none with no opener", async () => {
      const opener = await conversation(all)
      const states = { 'mcp:a': 'off' } as const
      const key = await mintCliToken({ kind: 'agent', userId: owner, teamId, name: 'key' })
      const accounts = async (sessionId: string) =>
        accountsOpenTo((await credentialSourceOf(sessionId))!)

      await mongoPackStore.saveStates({ botId: opener, teamId, ownerId: owner }, states, now)
      const free = await open(run(opener))

      expect((await mongoPackStore.bot({ botId: free, teamId, ownerId: owner })).states).toEqual(
        states,
      )
      expect(await accounts(free)).toBeNull()
      await keepAccounts({ sessionId: opener, teamId, userId: owner }, ['one'])
      expect(await accounts(await open(run(opener)))).toEqual(['one'])
      expect(await accounts(await open(key.token))).toEqual([])
    })
  })

  test('a person opens one as before, signed in or with their own CLI token', async () => {
    const personal = await mintCliToken({ kind: 'personal', userId: owner, name: 'cli' })

    for (const token of [await createUserSession(owner), personal.token]) {
      const [plain, chosen] = [crypto.randomUUID(), crypto.randomUUID()]

      await chat(token, plain)
      await chat(token, chosen, { credentialAccess: { linearWorkspaceIds: [workspace] } })
      expect((await stored(plain))?.credentialAccess).toBeUndefined()
      expect((await stored(chosen))?.credentialAccess?.linearWorkspaceIds).toEqual([workspace])
    }
    expect((await stored(await ask(personal.token)))?.credentialAccess).toMatchObject({
      allCredentials: true,
      allDevices: true,
    })
  })

  test('one that already exists keeps its selection when an agent writes to it', async () => {
    const token = run(await conversation(empty))

    for (const access of [all, partial, undefined]) {
      const [chatted, asked] = [await conversation(access), await conversation(access)]
      const last = prompts + 2
      const prompted = () => prompts === last

      await chat(token, chatted)
      await ask(token, { session_id: asked })
      for (let tries = 0; !prompted() && tries < 100; tries++) await Bun.sleep(20)
      expect(prompted()).toBe(true)
      for (const sessionId of [chatted, asked])
        expect(await throughBot(token, sessionId)).toEqual(access)
    }
  })
})
