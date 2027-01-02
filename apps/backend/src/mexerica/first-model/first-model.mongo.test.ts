// A new Agent answers on a model of the AI its person connected, and goes on to the next when the
// provider does not serve that one, through the real routes and turns, against a real MongoDB and a
// runtime over a real WebSocket. Runs when TEST_MONGODB_URI is set.
import * as agentRoutes from '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as runAdmission from '@/lib/agent/run-admission'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useRuntimeModels } from '@/lib/test/doubles/runtime-models'

import { FREE, startRuntime } from '../chrome-extension/model-lock.fixture'
import { startOnFirstModel } from '../model-config/waits-for-model'

const { endpoint, state, prompted, stop } = startRuntime()
const owner = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `bot-${teamId}`
const chat = `chat-${teamId}`
const now = new Date()
const A = 'google/model-a'
const B = 'google/model-b'
const CLOSED = 'This model models/model-a is no longer available to new users.'
let token = ''
let listed: string[] = []

useConversationChatRoute({
  resolveConversationChatRuntime: async () => ({ runtime: 'opencode', endpoint }) as never,
})
useRuntimeModels({
  runtimeModelCatalog: async () => ({
    models: listed.map((id) => ({ id, name: id.replace('google/', 'Google ') })),
    controls: { modelId: FREE, effort: [], fast: [] },
  }),
})

const app = new Hono().route('/agent', agentRoutes.agent).onError(errorHandler)
const textsIn = async (sessionId: string) =>
  (await agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()).map((message) =>
    JSON.stringify(message.parts),
  )
const modelOf = async () => {
  const doc = await getConversationBySessionId(bot)

  return doc?.settingsHistory?.flatMap(({ via, model }) => (model ? [[via, model.to?.value]] : []))
}

async function until(done: () => unknown) {
  const end = Date.now() + 15_000

  while (!(await done())) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}
const idle = () => until(() => !runAdmission.localSessionHasWork(owner, bot))
const say = async (text: string) => {
  const response = await app.request(`/agent/conversations/${chat}/channel-messages`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-atlas-client': 'nuphos-desktop/0.185.0',
    },
    body: JSON.stringify({ teamId, id: randomUUID(), text }),
  })

  expect(response.status).toBeLessThan(300)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a new Agent whose person just writes', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    configureTurnRunner(agentRoutes as never)
    installQueuedTurnStarter(startQueuedTurn)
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
    listed = [FREE, A, B]
    Object.assign(state, { model: A, listed: [FREE, A, B], refuses: {} })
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
      {
        ...base,
        sessionId: bot,
        title: 'Lima',
        avatar: 'bot',
        agentRuntime: 'opencode',
        runtimeId: 'runtime',
      },
      { ...base, sessionId: chat, title: '', kind: 'channel', agentSessionIds: [bot] },
    ] as never[])
  })
  afterAll(async () => {
    await idle()
    installQueuedTurnStarter(null)
    await agentMessages().deleteMany({ sessionId: { $in: [bot, chat] } })
    await agentConversations().deleteMany({ teamId })
    await userSessions().deleteMany({ userId: owner })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteOne({ _id: new ObjectId(owner) })
    await stop()
    await closeDb()
  })

  test('it has a model before the first message', async () => {
    await startOnFirstModel(bot)
    expect(await modelOf()).toEqual([['first_model', A]])
  })

  test('with only the free models, its person is still asked', async () => {
    listed = [FREE]
    await startOnFirstModel(bot)
    expect(await modelOf()).toBeUndefined()
  })

  test('a model its person chose stays', async () => {
    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { 'initialSessionConfig.model': B } },
    )
    await startOnFirstModel(bot)
    expect((await getConversationBySessionId(bot))?.initialSessionConfig?.model).toBe(B)
  })

  test('closed to the account, the next one answers the same message and the chat says so', async () => {
    state.refuses = { [A]: CLOSED }
    await startOnFirstModel(bot)
    await say('Quanto é 40 mais 2?')
    await until(() => prompted.length > 0)
    await idle()
    expect(state.model).toBe(B)
    expect(prompted).toHaveLength(1)
    expect(prompted[0]).toContain('Quanto é 40 mais 2?')
    expect(await modelOf()).toEqual([
      ['first_model', A],
      ['model_closed', B],
    ])
    const notes = (await textsIn(chat)).filter((text) => text.includes('não está disponível'))

    expect(notes).toHaveLength(1)
    expect(notes[0]).toContain('Google model-a não está disponível para a sua conta')
    expect(notes[0]).toContain('passei para Google model-b')
  }, 20_000)

  test('closed to the account, a model its person chose is never replaced', async () => {
    state.refuses = { [A]: CLOSED }
    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { 'initialSessionConfig.model': A } },
    )
    await say('Oi')
    await until(async () =>
      (await getConversationBySessionId(chat))?.timelineEvents?.some(
        ({ kind }) => kind === 'agent_reply_failed',
      ),
    )
    await idle()
    expect(prompted).toEqual([])
    expect(state.model).toBe(A)
  }, 20_000)
})
