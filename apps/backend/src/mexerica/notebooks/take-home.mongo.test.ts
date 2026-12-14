// "Take to my notebook" through the real route, on an isolated MongoDB.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { settings } from '@/mexerica/memory-control/settings'
import { agent } from '@/routes/agent'

import { entries } from './store'
import { quotedPost } from './take-home'

import type { AgentConversation } from '@/lib/agent/db/shared'

const id = () => new ObjectId().toHexString()
const teamId = id()
const owner = id()
const colleague = id()
const people = [owner, colleague]
const ownBot = crypto.randomUUID()
const secondBot = crypto.randomUUID()
const colleagueBot = crypto.randomUUID()
const room = crypto.randomUUID()
const closedRoom = crypto.randomUUID()
const tokens = new Map<string, string>()
const app = new Hono().route('/agent', agent).onError(errorHandler)
const base = `/agent/notebooks/${teamId}`

function conversation(sessionId: string, fields: Partial<AgentConversation>): AgentConversation {
  return {
    sessionId,
    teamId,
    userId: owner,
    title: sessionId,
    firstMessage: '',
    createdAt: new Date(),
    lastActiveAt: new Date('2026-12-01T00:00:00Z'),
    messageCount: 0,
    generalAccess: 'none',
    ...fields,
  }
}

function post(sessionId: string, messageId: string, text: string, author = 'Bruna Lima') {
  return {
    sessionId,
    userId: owner,
    messageId,
    index: 0,
    role: 'user' as const,
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1 as const,
      sender: { type: 'user' as const, id: colleague, displayName: author },
      source: 'nuphos' as const,
      sentAt: new Date().toISOString(),
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

async function take(who: string, body: Record<string, unknown>, token?: string) {
  return app.request(`${base}/take-home`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token ?? tokens.get(who) ?? who}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}
const body = (messageId: string, target = ownBot, source = room) => ({
  sourceChannelId: source,
  messageId,
  targetBotSessionId: target,
})

async function notebook(who: string, session: string) {
  const response = await app.request(`${base}/${session}`, {
    headers: { Authorization: `Bearer ${tokens.get(who) ?? who}` },
  })

  return ((await response.json()) as { items?: { text: string; kind: string; origin: string }[] })
    .items
}

describe('quotedPost', () => {
  test('names the channel and the author before the text', () => {
    expect(quotedPost('Produto', 'Bruna', 'Lançamento na sexta')).toBe(
      '[Produto · Bruna] Lançamento na sexta',
    )
  })

  test('keeps the entry within the notebook limit', () => {
    const quoted = quotedPost('Produto', 'Bruna', 'x'.repeat(5000))

    expect(quoted).toHaveLength(2000)
    expect(quoted.endsWith('…')).toBe(true)
  })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('take a channel post home', () => {
  const team = new ObjectId(teamId)
  const now = new Date()

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    for (const user of people) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      tokens.set(user, await createUserSession(user))
    }
  })
  beforeEach(async () => {
    await teams().insertOne({
      _id: team,
      name: 'Equipe de teste',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: people.map((user) => ({
        userId: new ObjectId(user),
        joinedAt: now,
        role: user === owner ? ('ADMINISTRATOR' as const) : ('EDITOR' as const),
      })),
    })
    await agentConversations().insertMany([
      conversation(ownBot, { avatar: 'a', title: 'Berga' }),
      conversation(secondBot, { avatar: 'b', title: 'Pesquisa' }),
      conversation(colleagueBot, { userId: colleague, avatar: 'c', title: 'Bot da Bruna' }),
      conversation(room, {
        kind: 'channel',
        group: true,
        title: 'Produto',
        participantIds: [colleague],
      }),
      conversation(closedRoom, {
        userId: colleague,
        kind: 'channel',
        group: true,
        title: 'Diretoria',
      }),
    ])
    await agentMessages().insertMany([
      post(room, 'm-ok', 'Lançamento confirmado para sexta.'),
      post(room, 'm-secret', `Acesso do painel: password="${crypto.randomUUID()}"`),
      post(closedRoom, 'm-closed', 'Orçamento reservado.'),
    ])
  })
  afterEach(async () => {
    await entries().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $in: [room, closedRoom] } })
    await settings().deleteMany({ teamId })
    await teams().deleteOne({ _id: team })
  })
  afterAll(async () => {
    if (!tokens.size) return
    await userSessions().deleteMany({ userId: { $in: people } })
    await users().deleteMany({ _id: { $in: people.map((user) => new ObjectId(user)) } })
    await closeDb()
  })

  test('the server announces the feature with the notebook targets', async () => {
    const response = await app.request(base, {
      headers: { Authorization: `Bearer ${tokens.get(owner)!}` },
    })

    expect(((await response.json()) as { takeHome?: boolean }).takeHome).toBe(true)
  })

  test('saves post, author and channel in the private Bot notebook and leaves the channel untouched', async () => {
    const before = await agentConversations().findOne({ sessionId: room })
    const response = await take(owner, body('m-ok'))

    expect(response.status).toBe(201)
    expect(await notebook(owner, ownBot)).toEqual([
      expect.objectContaining({
        kind: 'note',
        origin: 'human',
        quoted: true,
        text: '[Produto · Bruna Lima] Lançamento confirmado para sexta.',
      }),
    ])
    expect(await notebook(owner, secondBot)).toEqual([])
    expect(await notebook(owner, room)).toEqual([])
    expect(await agentMessages().countDocuments({ sessionId: room })).toBe(2)
    const after = await agentConversations().findOne({ sessionId: room })

    expect(after?.lastActiveAt).toEqual(before?.lastActiveAt)
    expect(after?.messageCount).toBe(before?.messageCount)
    expect(await entries().countDocuments({ teamId })).toBe(1)
    expect(await entries().findOne({ teamId })).toMatchObject({
      origin: 'human',
      quote: { sessionId: room, messageId: 'm-ok' },
    })
  })

  test('taking the same post twice is refused as a duplicate', async () => {
    expect((await take(owner, body('m-ok'))).status).toBe(201)
    expect((await take(owner, body('m-ok'))).status).toBe(409)
  })

  test("a channel the person cannot read, or another person's Bot, is not found", async () => {
    expect((await take(owner, body('m-closed', ownBot, closedRoom))).status).toBe(404)
    expect((await take(owner, body('m-ok', colleagueBot))).status).toBe(404)
    expect((await take(colleague, body('m-ok', ownBot))).status).toBe(404)
    expect((await take(owner, body('missing'))).status).toBe(404)
    expect((await take(owner, body('m-ok', room, room))).status).toBe(404)
    expect((await take(owner, body('m-ok', ownBot, ownBot))).status).toBe(404)
    expect(await entries().countDocuments({ teamId })).toBe(0)
  })

  test('a colleague can take the same post into their own Bot only', async () => {
    expect((await take(colleague, body('m-ok', colleagueBot))).status).toBe(201)
    expect(await notebook(owner, ownBot)).toEqual([])
  })

  test('a post with a password or token is refused by the credential guard', async () => {
    const response = await take(owner, body('m-secret'))

    expect(response.status).toBe(400)
    expect(await entries().countDocuments({ teamId })).toBe(0)
  })

  test('only a signed-in person may take a post, never a token acting for them', async () => {
    expect((await take(owner, body('m-ok'), signNuphosToken(owner, 60))).status).toBe(403)
    expect(await entries().countDocuments({ teamId })).toBe(0)
  })

  test('extra or missing fields are rejected', async () => {
    expect((await take(owner, { ...body('m-ok'), kind: 'decision' })).status).toBe(400)
    expect((await take(owner, { sourceChannelId: room, messageId: 'm-ok' })).status).toBe(400)
  })
})
