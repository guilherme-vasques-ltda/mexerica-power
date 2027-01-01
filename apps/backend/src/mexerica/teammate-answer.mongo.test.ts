// MEP-1679: a teammate's answer to a question card starts a turn that runs as them, so what only the
// owner may use stays the owner's. Real MongoDB, the real routes, queue and conversation token; the
// runtime and Composio are doubles. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { deliverWaitingAnswers } from '@/lib/agent/deliver-waiting-answers'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as runAdmission from '@/lib/agent/run-admission'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import * as threadBridge from '@/lib/agent/thread-bridge'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import * as requestStore from '@/lib/claude-code-preview/runtime-request-store'
import * as execution from '@/lib/claude-code-preview/session-execution-state'
import * as composioClient from '@/lib/composio'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { personalCredentials } from '@/models'
import * as agentRoutes from '@/routes/agent'
import { composioRoutes } from '@/routes/personal-credential-handouts'

type Prompt = { text?: string; message?: string; runtime: { env: Record<string, string> } }
type Turn = { actor: string; home: string; gmail: string; text: string }

const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const shared = `shared-${teamId}`
const other = `other-${teamId}`
const now = new Date()
const turns: Turn[] = []
const tokens: Record<string, string> = {}
const asked = {
  id: 'q1',
  question: 'Go on?',
  options: ['Yes', 'No'],
  status: 'open',
  category: 'decision',
  askedAt: now,
}
const nameOf = (id: string) => (id === owner ? 'owner' : id === guest ? 'guest' : id)

const gmail = new Hono().route('/teams/:teamId/composio', composioRoutes).onError(errorHandler)
const app = new Hono().route('/agent', agentRoutes.agent).onError(errorHandler)

async function readGmail(token: string) {
  const answer = await gmail.request(`/teams/${teamId}/composio/execute`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tool: 'GMAIL_FETCH_EMAILS', arguments: { max_results: 1 } }),
  })
  const body = (await answer.json()) as { error?: { code?: string } }

  return body.error?.code ?? String(answer.status)
}

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: {
        url: 'ws://runtime.test/acp',
        authKey: 'k',
        external: true,
        provider: 'claude-code',
      },
    }),
  runClaudeCodePreviewPrompt: async (args: Prompt) => {
    const token = args.runtime.env.NUPHOS_TOKEN!

    turns.push({
      actor: nameOf(verifyPreviewMcpToken(token)!.sub),
      home: nameOf(args.runtime.env.NUPHOS_SESSION_ACTOR ?? owner),
      gmail: await readGmail(token),
      text: args.text ?? args.message ?? '',
    })

    return { stopReason: 'end_turn' }
  },
} as never)

const composioFetch = (async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input))

  if (url.host !== 'backend.composio.dev') throw new Error(`No network in this test: ${url.host}`)

  // Composio's own schema of the action, read before it runs.
  if (url.pathname.endsWith('/tools/GMAIL_FETCH_EMAILS'))
    return Response.json({ input_parameters: { properties: { max_results: {} } } })

  return Response.json(
    url.pathname.includes('/tools/execute/')
      ? { successful: true, data: { messages: [] }, error: null }
      : { status: 'ACTIVE' },
  )
}) as typeof fetch

const decide = (as: string, path: string, body: object) =>
  app.request(`/agent/conversations/${shared}/${path}?teamId=${teamId}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens[as]}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const answerAs = (as: string) => decide(as, 'decisions/q1/answer', { choices: ['Yes'] })
const question = async () =>
  (await agentConversations().findOne({ sessionId: shared }))?.inputRequests?.find(
    (entry) => entry.id === 'q1',
  )?.status

async function until(done: () => unknown) {
  const end = Date.now() + 3_000

  while (!(await done())) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}
const ran = (count = 1) => until(() => turns.length >= count)
const idle = () => until(async () => !(await runAdmission.activeRunForSession(owner, shared)))

async function hold() {
  let release: (() => void) | null = null

  await until(async () => {
    release = await runAdmission.claimAgentRunForSession(owner, shared)

    return release
  })

  return release!
}

const AS_GUEST = { actor: 'guest', home: 'guest', gmail: 'personal_credential_owner_only' }
const AS_OWNER = { actor: 'owner', home: 'owner', gmail: '200' }

describe.skipIf(!process.env.TEST_MONGODB_URI)('a question a teammate answers', () => {
  const spies = [
    spyOn(requestStore, 'runtimeRequestStore'),
    spyOn(execution, 'conversationExecutionState'),
    spyOn(composioClient, 'composioAuthConfigId'),
    spyOn(globalThis, 'fetch'),
  ] as const
  const apiKey = config.byos.composio.apiKey

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    spies[0].mockResolvedValue({ waits: [] } as never)
    spies[1].mockResolvedValue({ state: 'idle' } as never)
    spies[2].mockImplementation((toolkit: string) => Promise.resolve(`ac_${toolkit}`))
    spies[3].mockImplementation(composioFetch as never)
    Object.assign(config.byos.composio, { apiKey: 'test' })
    await connectDb()
    configureTurnRunner(agentRoutes as never)
    await users().insertMany(
      [owner, guest].map((userId) => ({
        _id: new ObjectId(userId),
        name: nameOf(userId),
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await personalCredentials().insertOne({
      _id: new ObjectId(),
      userId: owner,
      provider: 'gmail',
      teamId,
      login: 'owner@example.invalid',
      providerUserId: 'x',
      composioAccountId: 'ca_owner',
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    } as never)
    tokens.owner = await createUserSession(owner)
    tokens.guest = await createUserSession(guest)
  })

  beforeEach(async () => {
    await idle()
    installQueuedTurnStarter(null)
    turns.length = 0
    await clearPendingUserMessages(owner, shared)
    await agentMessages().deleteMany({ sessionId: { $in: [shared, other] } })
    await agentConversations().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [owner, guest].map((userId) => ({
        userId: new ObjectId(userId),
        role: 'EDITOR' as const,
        joinedAt: now,
      })),
    })
    const row = {
      teamId,
      userId: owner,
      title: 'shared',
      agentRuntime: 'claude-code',
      claudeCodePreview: true,
      generalAccess: 'none',
      firstMessage: 'hi',
      messageCount: 1,
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      {
        ...row,
        sessionId: shared,
        participantIds: [guest],
        inputRequests: [asked],
      },
      { ...row, sessionId: other },
    ] as never)
  })

  afterAll(async () => {
    await idle()
    Object.assign(config.byos.composio, { apiKey })
    for (const spy of spies) spy.mockRestore()
    await clearPendingUserMessages(owner, shared)
    await agentMessages().deleteMany({ sessionId: { $in: [shared, other] } })
    await agentConversations().deleteMany({ teamId })
    await personalCredentials().deleteMany({ userId: owner })
    await userSessions().deleteMany({ userId: { $in: [owner, guest] } })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteMany({ _id: { $in: [owner, guest].map((id) => new ObjectId(id)) } })
    await closeDb()
  })

  test('the owner’s answer runs as the owner, with their Gmail', async () => {
    expect((await answerAs('owner')).status).toBe(200)
    await ran()
    expect(turns).toMatchObject([AS_OWNER])
  })

  test('a teammate’s answer runs as them, without the owner’s Gmail', async () => {
    expect((await answerAs('guest')).status).toBe(200)
    await ran()
    expect(turns).toMatchObject([AS_GUEST])
    expect(turns[0]!.text).toContain('a teammate')
  })

  test('a teammate’s dismissal, with its reason, runs as them', async () => {
    const answer = await decide('guest', 'decisions/q1/resolve', {
      resolution: 'dismissed',
      reason: 'read the mail instead',
    })

    expect(answer.status).toBe(200)
    await ran()
    expect(turns).toMatchObject([AS_GUEST])
  })

  test('a question is answered with the access the person has in the team now', async () => {
    const only = (userId: string) =>
      teams().updateOne(
        { _id: new ObjectId(teamId) },
        { $set: { members: [{ userId: new ObjectId(userId), role: 'EDITOR', joinedAt: now }] } },
      )

    for (const [stays, left] of [
      [guest, 'owner'],
      [owner, 'guest'],
    ] as const) {
      await only(stays)
      const tries = [
        await answerAs(left),
        await decide(left, 'decisions/q1/answer', { text: 'Go' }),
        await decide(left, 'decisions/q1/resolve', { resolution: 'dismissed' }),
        await decide(left, 'decisions/q1/explain', {}),
        await decide(left, 'decisions/q1/snooze', { until: null }),
      ]

      for (const { status } of tries) expect([403, 404]).toContain(status)
      expect(await question()).toBe('open')
    }
    expect(turns).toEqual([])
    expect((await answerAs('owner')).status).toBe(200)
    await ran()
  })

  test('an answer that waits in the queue keeps who gave it, apart from the owner’s notices', async () => {
    const release = await hold()
    const notice = (text: string) =>
      enqueuePendingUserMessage(
        owner,
        shared,
        buildPendingUserMessage({
          renderedText: text,
          source: 'agent.resource',
          actorUserId: owner,
          metadata: {
            source: 'nuphos',
            sender: { type: 'system', id: 'nuphos', displayName: 'N' },
          } as never,
        }),
      )

    await notice('before')
    expect((await answerAs('guest')).status).toBe(200)
    await notice('after')
    expect(await listPendingUserMessages(owner, shared)).toHaveLength(3)
    release()
    for (const count of [1, 2, 3]) {
      await until(async () => {
        await startQueuedTurn(owner, shared)

        return turns.length >= count
      })
      await idle()
    }
    expect(turns).toMatchObject([AS_OWNER, AS_GUEST, AS_OWNER])
    expect(turns[1]!.text).toContain('Go on?')
  })

  test('an answer kept for a runtime that comes back still runs as its author', async () => {
    const release = await hold()

    expect((await answerAs('guest')).status).toBe(200)
    const [message] = await listPendingUserMessages(owner, shared)

    await clearPendingUserMessages(owner, shared)
    await agentConversations().updateOne({ sessionId: shared }, {
      $set: { waitingAnswers: [{ requestId: 'q1', cause: 'offline', at: now, message }] },
    } as never)
    release()
    await deliverWaitingAnswers(shared)
    await ran()
    expect(turns).toMatchObject([AS_GUEST])
  })

  test('an answer whose author lost access while it waited does not run, and the question reopens', async () => {
    const release = await hold()

    expect((await answerAs('guest')).status).toBe(200)
    await agentConversations().updateOne({ sessionId: shared }, { $set: { participantIds: [] } })
    release()
    await startQueuedTurn(owner, shared).catch(() => {})
    await until(async () => (await question()) === 'open')
    expect(turns).toEqual([])
    expect(await listPendingUserMessages(owner, shared)).toEqual([])
  })

  test('a conversation the question is about hears a teammate’s answer only as that teammate', async () => {
    const allowed = spyOn(threadBridge, 'authorizeThreadDelivery').mockImplementation(
      (async () => ({
        target: await agentConversations().findOne({ sessionId: other }),
      })) as never,
    )

    try {
      for (const participantIds of [[], [guest]]) {
        turns.length = 0
        await agentConversations().updateOne({ sessionId: other }, { $set: { participantIds } })
        await agentConversations().updateOne({ sessionId: shared }, {
          $set: { inputRequests: [{ ...asked, about: [other] }] },
        } as never)
        expect((await answerAs('guest')).status).toBe(200)
        await ran(1 + participantIds.length)
        await Bun.sleep(300)
        expect(turns).toHaveLength(1 + participantIds.length)
        for (const turn of turns) expect(turn).toMatchObject(AS_GUEST)
        await idle()
      }
    } finally {
      allowed.mockRestore()
    }
  })
})
