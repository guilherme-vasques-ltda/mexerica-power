import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { withBergaFullAccess } from '@/mexerica/berga/full-access-test-support'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { requireAuth } from '@/middleware/auth'

import { botToolsCollection, dropGoneBotTools } from './bot-tools'
import { addBotToolRoutes } from './bot-tools-routes'

import type { AgentConversation } from '@/lib/agent/db'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const OTHER = '64b5f1c2e4b0a1d2c3e4f5a7'
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const CHAT = `chat-${crypto.randomUUID()}`
const BERGA = `berga-${crypto.randomUUID()}`
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [CHAT]: { sessionId: CHAT, userId: OWNER, teamId: TEAM } as AgentConversation,
  [BERGA]: {
    sessionId: BERGA,
    userId: OWNER,
    teamId: TEAM,
    metadata: { source: BERGA_SOURCE },
  } as AgentConversation,
}
let caller = OWNER
let agentRun = false
let enabled = true
let translation = true

useIdentity({
  authenticateToken: async () => ({
    user: { id: caller },
    ...(agentRun ? { agentRun: true } : { sessionId: 'sign-in' }),
  }),
  getTeamMembership: async (userId: string, teamId: string) =>
    teamId === TEAM && (userId === OWNER || userId === OTHER)
      ? ({ role: 'member' } as never)
      : null,
})
useAgentDb({
  getConversationBySessionId: async (sessionId: string) => conversations[sessionId] ?? null,
})

const settings = () =>
  ({
    enabled,
    translation: translation
      ? { freeChars: 0, overageUsdPerMChars: null, maxChars: 10 }
      : undefined,
  }) as unknown as MexericaTranscriptionSettings
const routes = new Hono<{ Variables: AuthVariables }>()

addBotToolRoutes(routes, '/mexerica-transcription', settings)
const app = new Hono()
  .route('/agent', new Hono().use('*', requireAuth).route('/', routes))
  .onError(errorHandler)
const path = (bot = BOT) => `/agent/mexerica-transcription/bots/${bot}/tools`
const call = (method: 'GET' | 'PUT', body?: unknown, bot?: string) =>
  app.request(path(bot), {
    method,
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const both = { transcription: true, translation: true }

describe.skipIf(!mongoEnabled)("the bot's tool switches", () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await botToolsCollection().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('both are off until the owner turns one on', async () => {
    const response = await call('GET')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tools: { transcription: false, translation: false } })
  })

  test('the owner turns each on and off apart', async () => {
    const put = await call('PUT', { transcription: false, translation: true })

    expect(await put.json()).toEqual({ tools: { transcription: false, translation: true } })
    expect(await (await call('GET')).json()).toEqual({
      tools: { transcription: false, translation: true },
    })
    translation = false
    expect(await (await call('GET')).json()).toEqual({
      tools: { transcription: false, translation: false },
    })
    translation = true
  })

  test('anyone else, a run token, a chat that is not a bot or bad input is refused', async () => {
    caller = OTHER
    expect((await call('GET')).status).toBe(404)
    expect((await call('PUT', both)).status).toBe(404)
    caller = OWNER
    agentRun = true
    expect((await call('PUT', both)).status).toBe(403)
    agentRun = false
    expect((await call('GET', undefined, CHAT)).status).toBe(404)
    expect((await call('PUT', { transcription: true })).status).toBe(400)
    expect(await botToolsCollection().findOne({ _id: BOT })).toMatchObject({
      ownerId: OWNER,
      transcription: false,
      translation: true,
    })
  })

  test('the owner’s Berga has its switches only with full access; nobody else or a run token', async () => {
    await withBergaFullAccess(true, async () => {
      expect(await (await call('GET', undefined, BERGA)).json()).toEqual({
        tools: { transcription: false, translation: false },
      })
      expect(await (await call('PUT', both, BERGA)).json()).toEqual({ tools: both })
      caller = OTHER
      expect((await call('GET', undefined, BERGA)).status).toBe(404)
      caller = OWNER
      agentRun = true
      expect((await call('PUT', both, BERGA)).status).toBe(403)
      agentRun = false
    })
    await withBergaFullAccess(false, async () => {
      expect((await call('GET', undefined, BERGA)).status).toBe(404)
      expect((await call('PUT', both, BERGA)).status).toBe(404)
    })
  })

  test('with transcription off the routes answer as from an older server', async () => {
    enabled = false
    expect((await call('GET')).status).toBe(404)
    enabled = true
  })

  test("a bot handed to someone else starts off, and a deleted bot's choice goes", async () => {
    await call('PUT', both)
    conversations[BOT] = { ...conversations[BOT], userId: OTHER } as AgentConversation
    caller = OTHER
    expect(await (await call('GET')).json()).toEqual({
      tools: { transcription: false, translation: false },
    })
    caller = OWNER
    conversations[BOT] = { ...conversations[BOT], userId: OWNER } as AgentConversation
    await botToolsCollection().insertOne({
      _id: `gone-${crypto.randomUUID()}`,
      teamId: TEAM,
      ownerId: OWNER,
      ...both,
      updatedAt: new Date(),
    })
    expect(await dropGoneBotTools()).toBeGreaterThanOrEqual(1)
    expect(
      await botToolsCollection().countDocuments({ teamId: TEAM, _id: { $regex: '^gone-' } }),
    ).toBe(0)
  })
})
