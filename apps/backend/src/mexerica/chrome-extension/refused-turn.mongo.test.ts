// What a person sees when the model may not read the conversation, through the real routes and turns,
// against a real MongoDB and a runtime over a real WebSocket. Runs when TEST_MONGODB_URI is set.
import * as agentRoutes from '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import * as runAdmission from '@/lib/agent/run-admission'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'

import { markChromeRead } from './model-lock'
import { FREE, PAID, startRuntime } from './model-lock.fixture'

const { endpoint, state, prompted, stop } = startRuntime()
const owner = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `bot-${teamId}`
const chat = `chat-${teamId}`
const now = new Date()
const REFUSAL =
  'Este modelo gratuito pode usar seus dados para melhorar ou treinar a IA. Esta conversa tem conteúdo do seu Chrome, então escolha outro modelo.'
let token = ''

useConversationChatRoute({
  resolveConversationChatRuntime: async () => ({ runtime: 'opencode', endpoint }) as never,
})

const app = new Hono().route('/agent', agentRoutes.agent).onError(errorHandler)
const post = (path: string, body: object) =>
  app.request(`/agent${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-atlas-client': 'nuphos-desktop/0.185.0',
      'x-atlas-locale': 'pt-BR',
      'accept-language': 'pt-BR',
    },
    body: JSON.stringify(body),
  })
const textsIn = async (sessionId: string) =>
  (await agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()).map((message) =>
    JSON.stringify(message.parts),
  )

async function until(done: () => unknown) {
  const end = Date.now() + 20_000

  while (!(await done())) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}
const idle = () => until(() => !runAdmission.localSessionHasWork(owner, bot))
const ask = async (text: string) => {
  const response = await post('/chat', {
    id: bot,
    teamId,
    streamId: randomUUID(),
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
  })
  const frames = (await response.text())
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>)

  await idle()

  return frames
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a message the model may not get', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    configureTurnRunner(agentRoutes as never)
    await users().insertOne({
      _id: new ObjectId(owner),
      name: 'Ana',
      username: owner,
      email: `${owner}@example.invalid`,
      language: 'pt-BR',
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
    token = await createUserSession(owner)
  })
  beforeEach(async () => {
    await idle()
    state.model = FREE
    prompted.length = 0
    await agentMessages().deleteMany({ sessionId: { $in: [bot, chat] } })
    await agentConversations().deleteMany({ teamId })
    const base = {
      teamId,
      userId: owner,
      firstMessage: 'hi',
      messageCount: 0,
      generalAccess: 'none',
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...base, sessionId: bot, title: 'Lima', avatar: 'bot', agentRuntime: 'opencode' },
      { ...base, sessionId: chat, title: '', kind: 'channel', agentSessionIds: [bot] },
    ] as never[])
    await markChromeRead(bot)
  })
  afterAll(async () => {
    await idle()
    await agentMessages().deleteMany({ sessionId: { $in: [bot, chat] } })
    await agentConversations().deleteMany({ teamId })
    await userSessions().deleteMany({ userId: owner })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteOne({ _id: new ObjectId(owner) })
    await stop()
    await closeDb()
  })

  test('typed in the conversation, it stays there with the reason, and is not sent again', async () => {
    const frames = await ask('Compare os preços')

    expect(frames.find(({ type }) => type === 'turn-interrupted')).toMatchObject({
      message: REFUSAL,
      fix: 'choose_model',
      code: 'no_reply',
    })
    expect(frames.filter(({ type }) => type === 'error')).toEqual([])
    expect(frames.some(({ type }) => type === 'atlas-turn-complete')).toBe(true)
    expect(prompted).toEqual([])
    const stored = await textsIn(bot)

    expect(stored[0]).toContain('Compare os preços')
    expect(stored.at(-1)).toContain(REFUSAL)

    state.model = PAID
    await ask('E agora?')
    expect(prompted.at(-1)).toContain('E agora?')
  })

  test('in the chat with the Agent, the reason comes there and the next model gets every message', async () => {
    const say = (text: string) =>
      post(`/conversations/${chat}/channel-messages`, { teamId, id: randomUUID(), text })

    expect((await say('Leia a primeira')).status).toBeLessThan(300)
    await until(async () => (await textsIn(chat)).some((text) => text.includes(REFUSAL)))
    await idle()
    expect(prompted).toEqual([])
    expect((await textsIn(chat))[0]).toContain('Leia a primeira')

    state.model = PAID
    await say('Leia a segunda')
    await until(() => prompted.length > 0)
    await idle()
    expect(prompted.join('\n')).toContain('Leia a primeira')
    expect(prompted.join('\n')).toContain('Leia a segunda')
  })
})
