import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { users } from '@/lib/identity/shared'
import { requireAuth } from '@/middleware/auth'

import { createReplySuggestionRoutes } from './routes'
import { replySuggestionDeps, suggestReplies } from './service'
import { eraseAccountReplySuggestions, replySuggestionsOn, setReplySuggestions } from './store'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { ReplySuggestionDeps } from './service'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ana = new ObjectId()
const bia = new ObjectId()
const people = [ana, bia]
const me = ana.toHexString()
const team = new ObjectId().toHexString()

describe.skipIf(!hasMongo)('reply suggestions with real sessions and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_reply_suggestions_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    const now = new Date()

    await users().insertMany(
      people.map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.test`,
        name: 'Sample person',
        username: _id.toHexString(),
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId: { $in: people.map((id) => id.toHexString()) } })
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  async function signIn(user: ObjectId) {
    const token = await createUserSession(user.toHexString())
    const suggest = mock(() => Promise.resolve(['Qual o prazo?']))
    const ai = mock(() => Promise.resolve('ready' as const))
    const app = new Hono()

    app.onError(errorHandler)
    app.route(
      '/s',
      createReplySuggestionRoutes(requireAuth, {
        read: replySuggestionsOn,
        save: setReplySuggestions,
        ai,
        suggest,
      }),
    )
    const call = async (method: string, body?: unknown, path = '/s') => {
      const response = await app.request(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })

      return { status: response.status, json: (await response.json()) as Record<string, unknown> }
    }

    return { app, call, suggest }
  }

  test('starts on, and each person turns off only their own', async () => {
    const mine = await signIn(ana)
    const theirs = await signIn(bia)

    expect(await mine.call('GET')).toEqual({ status: 200, json: { version: 1, enabled: true } })
    expect((await mine.call('PUT', { enabled: false })).json).toEqual({
      version: 1,
      enabled: false,
    })
    expect((await mine.call('GET', undefined, '/s?teamId=team')).json).toEqual({
      version: 1,
      enabled: false,
      ai: 'ready',
    })
    expect((await theirs.call('GET')).json.enabled).toBe(true)
    await mine.call('PUT', { enabled: true })
    expect((await mine.call('GET')).json.enabled).toBe(true)
  })

  test('refuses malformed requests and anyone without a session', async () => {
    const { app, call, suggest } = await signIn(ana)

    for (const body of [{}, { enabled: 'yes' }, { enabled: true, more: 1 }])
      expect((await call('PUT', body)).status).toBe(400)
    for (const body of [{}, { channelId: 'c' }, { channelId: '', messageId: 'm' }])
      expect((await call('POST', body)).status).toBe(400)
    expect((await app.request('/s')).status).toBe(401)
    expect(suggest).not.toHaveBeenCalled()
    expect((await call('POST', { channelId: 'c', messageId: 'm' })).json).toEqual({
      version: 1,
      messageId: 'm',
      suggestions: ['Qual o prazo?'],
    })
    expect(suggest).toHaveBeenCalledWith({ userId: me, channelId: 'c', messageId: 'm' })
  })

  test('an erased account keeps nothing and cannot turn it on again', async () => {
    const theirs = await signIn(bia)

    await theirs.call('PUT', { enabled: false })
    await eraseAccountReplySuggestions(bia.toHexString())
    expect((await theirs.call('GET')).json.enabled).toBe(false)
    expect((await theirs.call('PUT', { enabled: true })).status).toBe(404)
  })

  async function chatWith(patch: Partial<AgentConversation> = {}, bot: object = {}) {
    const [chat, botId, message] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
    const now = new Date()
    const base = { userId: me, teamId: team, createdAt: now, updatedAt: now, generalAccess: 'none' }

    await agentConversations().insertMany([
      { ...base, sessionId: chat, kind: 'channel', title: '', agentSessionIds: [botId], ...patch },
      { ...base, sessionId: botId, title: 'Bot', isBot: true, ...bot },
    ] as unknown as AgentConversation[])
    await agentMessages().insertOne({
      sessionId: chat,
      userId: me,
      messageId: message,
      index: 1,
      role: 'assistant',
      parts: [{ type: 'text', text: 'Tenho duas versões prontas.' }],
      metadata: {
        version: 1,
        source: 'agent.thread',
        sourceSessionId: botId,
        sentAt: now.toISOString(),
        sender: { type: 'agent', id: botId, displayName: 'Bot' },
      },
      createdAt: now,
    } as unknown as AgentMessage)

    return { userId: me, channelId: chat, messageId: message }
  }

  function computer() {
    const drafts: ReplySuggestionDeps['answer'] = async ({ ready }) =>
      (await ready?.()) ? '["Qual fica pronto primeiro?"]' : undefined
    const answer = mock(drafts)
    const deps = {
      ...replySuggestionDeps,
      endpoint: () => Promise.resolve({}),
      runtimes: () =>
        Promise.resolve([
          { id: 'mine', provider: 'mexerica-engine', local: { ownerUserId: me, online: true } },
        ]),
      answer,
    } as unknown as ReplySuggestionDeps

    return { answer, deps }
  }

  test('only the owner’s private chat with a Bot that waits for them asks the AI', async () => {
    const { answer, deps } = computer()

    await setReplySuggestions(me, false)
    expect(await suggestReplies(await chatWith(), deps)).toEqual([])
    expect(answer).not.toHaveBeenCalled()
    await setReplySuggestions(me, true)

    expect(await suggestReplies(await chatWith(), deps)).toEqual(['Qual fica pronto primeiro?'])
    expect(answer).toHaveBeenCalledTimes(1)
    expect(answer.mock.calls[0]?.[0].text).toContain('Tenho duas versões prontas.')
    answer.mockClear()
    const open = { inputRequests: [{ id: 'q', status: 'open' }] }

    for (const refused of [
      await chatWith({ group: true }),
      await chatWith({ title: 'Equipe' }),
      await chatWith({ participantIds: [me, bia.toHexString()] }),
      await chatWith({}, open),
      await chatWith({}, { archivedAt: new Date() }),
      await chatWith({}, { userId: bia.toHexString() }),
      { ...(await chatWith()), messageId: 'older' },
      { ...(await chatWith()), userId: bia.toHexString() },
    ])
      expect(await suggestReplies(refused, deps)).toEqual([])
    expect(answer).not.toHaveBeenCalled()
  })

  test('the day’s limit holds in the database', async () => {
    const { answer, deps } = computer()

    await setReplySuggestions(me, true)
    await db()
      .collection('mexerica_voice_counters')
      .updateMany(
        { _id: { $regex: `^reply-suggestions:${me}:` } as never },
        { $set: { count: 200 } },
      )
    expect(await suggestReplies(await chatWith(), deps)).toEqual([])
    // The session opened, and the AI got no text.
    expect(await answer.mock.results[0]?.value).toBeUndefined()
  })
})
