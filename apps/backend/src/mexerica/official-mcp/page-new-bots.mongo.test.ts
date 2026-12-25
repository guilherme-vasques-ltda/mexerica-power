// A Bot made from a conversation where a page was read, by the tool and by the route a turn may call.
// Real MongoDB, the whole app and the token a run is given; only the computer is chosen here.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, upsertConversationShell } from '@/lib/agent/db'
import { authorizeThreadDelivery } from '@/lib/agent/thread-bridge'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { closeDb, connectDb } from '@/lib/db'
import { signNuphosToken } from '@/lib/identity/auth'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'

import { pluginMarkedBots } from '../plugins/private-bots'

import { holdPage, markPage } from './page-rooms'

const owner = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const now = new Date()

useConversationChatRoute({
  resolveNewConversationRuntime: async () => ({ agentRuntime: 'claude-code' }),
})
const { app } = await import('@/index-app')

async function conversation(change: object = { bot: { avatar: 'base' } }) {
  const sessionId = crypto.randomUUID()

  await upsertConversationShell({
    sessionId,
    userId: owner,
    teamId,
    title: 'Conversa',
    firstMessage: '',
    agentRuntime: 'claude-code',
    ...change,
  } as never)

  return sessionId
}

async function reader() {
  const sessionId = await conversation()

  await markPage({ teamId, userId: owner }, [sessionId])

  return sessionId
}

const byTool = (from: string, change: object = {}) =>
  createSessionTools(owner, from, teamId).create_bot!.execute!(
    { label: 'Bot', name: 'Ajudante', instructions: 'Siga o plano.', ...change } as never,
    { toolCallId: 'bot', messages: [] },
  ) as Promise<{ session_id?: string; error?: string; public?: boolean }>

async function byRoute(from: string) {
  const response = await app.request('/agent/bots', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await signNuphosToken(owner, 600, from)}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ teamId, title: 'Ajudante', agentRuntime: 'claude-code' }),
  })

  expect(response.status).toBe(201)

  return ((await response.json()) as { sessionId: string }).sessionId
}

const held = async (sessionId: string) => (await holdPage([sessionId])).has(sessionId)
const bots = () => agentConversations().countDocuments({ teamId, avatar: { $exists: true } })

describe.skipIf(!process.env.TEST_MONGODB_URI)('A new Bot and the page rule', () => {
  const publicBots = config.mexericaPublicBots.enabled

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    config.mexericaPublicBots.enabled = true
    await connectDb()
    await users().insertOne({
      _id: new ObjectId(owner),
      name: 'Ana',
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
      members: [{ userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: now }],
    })
  })

  afterAll(async () => {
    config.mexericaPublicBots.enabled = publicBots
    await Promise.all([
      agentConversations().deleteMany({ teamId }),
      pluginMarkedBots().deleteMany({ teamId }),
      users().deleteOne({ _id: new ObjectId(owner) }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
    await closeDb()
  })

  test('one made with the tool is held to the rule of the conversation that made it', async () => {
    const [page, plain] = await Promise.all([reader(), conversation()])
    const [fromPage, fromPlain] = await Promise.all([byTool(page), byTool(plain)])

    expect(fromPage.error).toBeUndefined()
    expect(await held(fromPage.session_id!)).toBe(true)
    expect(await held(fromPlain.session_id!)).toBe(false)
  })

  test('one a helper job makes is held too, and still hears from the Bot that read', async () => {
    const page = await reader()
    const helper = await conversation({ parentSessionId: page, source: 'agent.thread' })

    await markPage({ teamId, userId: owner }, [helper])
    const { session_id: made } = await byTool(helper)

    expect(await held(made!)).toBe(true)
    await authorizeThreadDelivery({
      userId: owner,
      teamId,
      sessionId: page,
      locale: 'en',
      targetSessionId: made!,
    })
  })

  test('one made over the route with the token of a run is held the same way', async () => {
    const [page, plain] = await Promise.all([reader(), conversation()])

    expect(await held(await byRoute(page))).toBe(true)
    expect(await held(await byRoute(plain))).toBe(false)
  })

  test('none is born public from a conversation where a page was read', async () => {
    const [page, plain] = await Promise.all([reader(), conversation()])
    const before = await bots()

    expect(await byTool(page, { public: true })).toEqual({
      error: expect.stringContaining('private'),
    })
    expect(await bots()).toBe(before)
    expect((await byTool(plain, { public: true })).public).toBe(true)
  })
})
