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

import { defaults } from './preferences'
import { replyStyle } from './style'
import { createReplySuggestionRoutes } from './routes'
import { replySuggestionDeps, suggestReplies } from './service'
import {
  readPreferences,
  REPLY_SUGGESTIONS_DATA,
  eraseAccountReplySuggestions,
  replySuggestionsOn,
  setReplySuggestions,
} from './store'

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

    await db()
      .collection('teams')
      .insertOne({ _id: new ObjectId(team), members: people.map((userId) => ({ userId })) })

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
    const catalog = mock(async () => ({
      ai: 'ready' as const,
      models: [{ runtimeId: 'mine', model: 'compact', label: 'Office · compact' }],
    }))
    const app = new Hono()

    app.onError(errorHandler)
    app.route(
      '/s',
      createReplySuggestionRoutes(requireAuth, {
        read: replySuggestionsOn,
        save: setReplySuggestions,
        catalog,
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

    return { app, call, suggest, catalog }
  }

  test('starts on, and each person turns off only their own', async () => {
    const mine = await signIn(ana)
    const theirs = await signIn(bia)

    expect(await mine.call('GET')).toEqual({ status: 200, json: { version: 1, enabled: true } })
    expect((await mine.call('PUT', { enabled: false })).json).toEqual({
      version: 1,
      enabled: false,
    })
    expect((await mine.call('GET', undefined, '/s?teamId=' + team)).json).toMatchObject({
      version: 1,
      enabled: false,
      ai: 'ready',
      preferences: defaults,
    })
    expect((await theirs.call('GET')).json.enabled).toBe(true)
    await mine.call('PUT', { enabled: true })
    expect((await mine.call('GET')).json.enabled).toBe(true)
  })

  test('the account switch and the team’s reply preferences survive each other', async () => {
    const mine = await signIn(ana)
    const theirs = await signIn(bia)
    const selection = { runtimeId: 'mine', model: 'compact' }
    const preferences = { selection, prompt: 'Frases curtas', personalize: false }
    const save = (value: object) => mine.call('PUT', { teamId: team, preferences: value })
    const read = () => mine.call('GET', undefined, '/s?teamId=' + team)
    const other = new ObjectId().toHexString()

    expect((await mine.call('GET', undefined, '/s?teamId=' + other)).status).toBe(404)
    expect((await mine.call('PUT', { teamId: other, preferences })).status).toBe(404)
    for (const invalid of [
      { ...preferences, prompt: 'a'.repeat(2001) },
      { ...preferences, personalize: 1 },
      { ...preferences, selection: { ...selection, model: 'unlisted' } },
      { ...preferences, selection: { ...selection, runtimeId: 'someone-else' } },
      { ...preferences, prompt: 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD' },
    ])
      expect((await save(invalid)).status).toBe(400)
    const changed = await save(preferences)

    expect(changed.status).toBe(200)
    expect(changed.json.revision).not.toBe('default')
    expect((await read()).json).toMatchObject({
      enabled: true,
      preferences,
      revision: changed.json.revision,
    })
    expect((await theirs.call('GET', undefined, '/s?teamId=' + team)).json.preferences).toEqual(
      defaults,
    )
    await mine.call('PUT', { enabled: false })
    expect((await read()).json).toMatchObject({ enabled: false, preferences })
    await mine.call('PUT', { enabled: true })
    const reset = await save({ prompt: ' ', personalize: true })

    expect(reset.json).toMatchObject({ enabled: true, preferences: defaults })
    expect(reset.json.revision).not.toEqual(changed.json.revision)
    await save(preferences)
    await REPLY_SUGGESTIONS_DATA.eraseTeam!(team)
    expect((await read()).json.preferences).toEqual(defaults)
  })

  test('keywords work and private instructions explain why they could not be saved', async () => {
    const mine = await signIn(ana)
    const save = (prompt: string) =>
      mine.call('PUT', { teamId: team, preferences: { ...defaults, prompt } })

    for (const text of ['Palavras-chave: objetivo, direto', 'A palavra-chave é clareza']) {
      expect((await save(text)).status).toBe(200)
    }
    for (const text of [
      'A palavra-chave é clareza. Minha chave é 1234',
      'Assine como ana@example.com',
      'API key: abc123',
    ]) {
      const result = await save(text)

      expect(result.status).toBe(400)
      expect(result.json).toMatchObject({ error: { code: 'invalid_reply_instructions' } })
    }
    expect((await readPreferences(me, team)).preferences.prompt).toBe('A palavra-chave é clareza')
    await save('')
  })

  test('a missing model can be kept but cannot be selected again', async () => {
    const mine = await signIn(ana)
    const preferences = { ...defaults, selection: { runtimeId: 'mine', model: 'compact' } }
    const save = (value: object) => mine.call('PUT', { teamId: team, preferences: value })

    expect((await save(preferences)).status).toBe(200)
    mine.catalog.mockResolvedValue({ ai: 'ready', models: [] })
    const next = { ...preferences, personalize: false, prompt: 'Pergunte pelos testes.' }

    expect((await save(next)).json.preferences).toEqual(next)
    expect((await save(defaults)).status).toBe(200)
    expect((await save(next)).status).toBe(400)
  })

  test('decision choices are independent, preserved on old-client saves, and never silently reset', async () => {
    const mine = await signIn(ana)
    const decision = { mode: 'model', runtimeId: 'mine', model: 'compact' }
    const save = (preferences: object) => mine.call('PUT', { teamId: team, preferences })

    expect((await save({ ...defaults, decision: { mode: 'auto' } })).status).toBe(400)
    expect(
      (await save({ ...defaults, decision: { ...decision, runtimeId: 'other' } })).status,
    ).toBe(400)
    expect((await save({ ...defaults, decision })).status).toBe(200)
    mine.catalog.mockResolvedValue({ ai: 'ready', models: [] })
    const legacy = { selection: null, prompt: 'Muito breve', personalize: false }
    const changed = await save(legacy)

    expect(changed.json.preferences).toEqual({ ...legacy, decision })
    expect((await save({ ...defaults, decision })).status).toBe(200)
    expect((await save({ ...defaults, decision: { mode: 'chat' } })).status).toBe(200)
    expect((await save({ ...defaults, decision })).status).toBe(400)
    expect((await save(defaults)).status).toBe(200)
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

    await theirs.call('PUT', { teamId: team, preferences: { ...defaults, prompt: 'Formal' } })
    await theirs.call('PUT', { enabled: false })
    await eraseAccountReplySuggestions(bia.toHexString())
    expect((await theirs.call('GET')).json.enabled).toBe(false)
    expect((await readPreferences(bia.toHexString(), team)).preferences).toEqual(defaults)
    expect((await theirs.call('PUT', { teamId: team, preferences: defaults })).status).toBe(404)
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
      replyOrigin: { botSessionId: botId, runtimeId: 'mine', model: 'compact', managed: false },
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

  test('style comes only from my replies in other private chats in this team', async () => {
    const { channelId } = await chatWith({}, { avatar: 'circle' })
    const head = (await agentMessages().findOne({ sessionId: channelId }))!
    const { _id, ...base } = head
    const reply = (index: number, text: string) => ({
      ...base,
      index,
      messageId: crypto.randomUUID(),
      role: 'user' as const,
      metadata: {
        version: 1 as const,
        source: 'nuphos' as const,
        sentAt: new Date().toISOString(),
        sender: { type: 'user' as const, id: me, displayName: 'Sample' },
      },
      parts: [{ type: 'text', text }],
    })

    await agentMessages().insertMany([
      reply(2, 'veja o primeiro'),
      { ...base, index: 3, messageId: crypto.randomUUID() },
      reply(4, 'tente outro'),
      { ...base, index: 5, messageId: crypto.randomUUID() },
      reply(6, 'agora teste'),
    ])
    const style = () => replyStyle(me, team, 'another')

    expect(await style()).toContain('lowercase')
    expect(await style()).not.toContain('agora')
    expect(await replyStyle(me, team, channelId)).toBe('')
    expect(await replyStyle(me, 'other-team', 'another')).toBe('')
    expect(await replyStyle(bia.toHexString(), team, 'another')).toBe('')
    await agentConversations().updateOne({ sessionId: channelId }, { $set: { group: true } })
    expect(await style()).toBe('')
  })

  function computer() {
    const drafts: ReplySuggestionDeps['answer'] = async ({ ready }) =>
      (await ready?.()) ? '["Qual fica pronto primeiro?"]' : undefined
    const answer = mock(drafts)
    const deps = {
      ...replySuggestionDeps,
      endpoint: () => Promise.resolve({}),
      runtimes: () =>
        Promise.resolve([
          {
            id: 'mine',
            provider: 'mexerica-engine',
            local: { ownerUserId: me, online: true, engine: { kind: 'card', model: 'compact' } },
          },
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

  test('a reply is no longer available after leaving the team', async () => {
    const { answer, deps } = computer()
    const ask = await chatWith()

    expect(await suggestReplies(ask, deps)).toHaveLength(1)
    const teams = db().collection('teams')
    const row = { _id: new ObjectId(team), 'members.userId': ana }

    await teams.updateOne(row, { $set: { 'members.$.deletedAt': new Date() } })
    try {
      expect(await suggestReplies(ask, deps)).toEqual([])
      expect(await suggestReplies(await chatWith(), deps)).toEqual([])
      expect(answer).toHaveBeenCalledTimes(1)
    } finally {
      await teams.updateOne(row, { $unset: { 'members.$.deletedAt': '' } })
    }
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
    expect(answer).not.toHaveBeenCalled()
  })
})
