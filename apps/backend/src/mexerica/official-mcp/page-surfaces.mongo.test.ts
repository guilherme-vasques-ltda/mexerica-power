import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversations } from '@/lib/agent/db'
import { setGeneralAccess } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { availableTo } from '@/lib/agent/memory-native/store/availability'
import { agentMemories } from '@/lib/agent/memory-native/store/shared'
import { prepareThread } from '@/lib/agent/thread-delegation'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { JOURNAL_COLLECTION } from '@/lib/journal'
import { useIdentity } from '@/lib/test/doubles/identity'
import { agentJournal } from '@/routes/agent-journal'
import { agent } from '@/routes/agent/router'
import { persistAcceptedConversationTurn } from '@/routes/agent/transcript'

import { pluginMarkedBots } from '../plugins/private-bots'
import { reservedViewFor } from '../reserved-bots/boundary'
import { indexMessageBatch } from '../search/indexer'
import { createMessageSearchRoutes } from '../search/routes'
import { searchTeamMessages } from '../search/service'
import { messageSearchIndex, setupMessageSearchIndexes } from '../search/store'

import { holdPage, markPage } from './page-rooms'

import type { AgentConversation } from '@/lib/agent/db/shared'

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const TEXT = 'jabuticaba'

// 'person' is the owner in the app; any other token is the run of the session it names.
useIdentity({
  authenticateToken: (token: string) =>
    Promise.resolve({
      user: { id: owner, name: 'Owner', email: 'owner@example.invalid' },
      ...(token === 'person' ? {} : { agentRun: true, runSessionId: token }),
    } as never),
  getTeamMembership: () => Promise.resolve({ role: 'MEMBER' } as never),
})

const app = new Hono()
  .route('/agent', agent)
  .route('/agent-journal', agentJournal)
  .route(
    '/search',
    createMessageSearchRoutes({
      verifyTeamId: (_c, asked) => Promise.resolve(asked),
      search: (query) =>
        searchTeamMessages(query, { isBackfillPending: () => Promise.resolve(false) }),
    }),
  )
  .onError(errorHandler)

async function bot(at = new Date()) {
  const sessionId = randomUUID()
  const message = {
    messageId: randomUUID(),
    index: 0,
    role: 'assistant' as const,
    parts: [{ type: 'text', text: `${TEXT} ${sessionId}` }],
    createdAt: at,
    updatedAt: at,
  }

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    avatar: 'base',
    agentRuntime: 'claude-code',
    title: '',
    firstMessage: '',
    messageCount: 1,
    generalAccess: 'none',
    checkpoint: { goal: `${TEXT} ${sessionId}` },
    createdAt: at,
    lastActiveAt: at,
  } as never)
  await agentMessages().insertOne({ sessionId, userId: owner, ...message } as never)
  await indexMessageBatch({ teamId, sessionId, ownerUserId: owner, messages: [message] })
  await agentMemories().insertOne({ userId: owner, teamId, conversationId: sessionId } as never)
  await db()
    .collection(JOURNAL_COLLECTION)
    .insertOne({
      sessionId,
      seq: 0,
      eventId: randomUUID(),
      type: 'message',
      ts: at.toISOString(),
      actor: { userId: owner, teamId },
      payload: {},
    })

  return { sessionId, messageId: message.messageId }
}

const send = (sessionId: string, ...ids: string[]) =>
  persistAcceptedConversationTurn({
    sessionId,
    userId: owner,
    teamId,
    messages: ids.map((id) => ({ id, role: 'user', parts: [{ type: 'text', text: 'copied' }] })),
    firstMessage: 'copied',
    locale: 'en',
    credentialAccess: undefined,
    agentRuntime: 'claude-code',
  })

const SURFACES = {
  'the list and its preview': (token: string) => get(`/agent/conversations?limit=50&`, token),
  search: (token: string) => get(`/search/messages?q=${TEXT}&`, token),
  'the activity log': (token: string) => get('/agent-journal?', token),
  'the activity log, by event': (token: string) => get('/agent-journal?view=events&', token),
}

async function get(path: string, token: string) {
  const response = await app.request(`${path}teamId=${teamId}`, {
    headers: { authorization: `Bearer ${token}` },
  })

  expect(response.status).toBe(200)

  return response.text()
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('What else shows where a page was read', () => {
  let page: Awaited<ReturnType<typeof bot>>
  let held: Awaited<ReturnType<typeof bot>>
  let plain: Awaited<ReturnType<typeof bot>>

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    await setupMessageSearchIndexes()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: new Date() }],
    })
    page = await bot()
    held = await bot()
    plain = await bot()
    await markPage({ teamId, userId: owner }, [page.sessionId, held.sessionId])
  })

  afterAll(async () => {
    await Promise.all([
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: owner }),
      agentMemories().deleteMany({ userId: owner }),
      messageSearchIndex().deleteMany({ teamId }),
      db().collection(JOURNAL_COLLECTION).deleteMany({ 'actor.userId': owner }),
      pluginMarkedBots().deleteMany({ userId: owner }),
      teams().deleteMany({ _id: new ObjectId(teamId) }),
    ])
    await closeDb()
  })

  for (const [name, read] of Object.entries(SURFACES))
    test(`${name}: another Bot is not shown it; the owner and Bots under the rule are`, async () => {
      const other = await read(plain.sessionId)

      expect(other).toContain(plain.sessionId)
      expect(other).not.toContain(page.sessionId)
      for (const token of ['person', page.sessionId, held.sessionId])
        expect(await read(token)).toContain(page.sessionId)
    })

  test('memories saved from it, and its progress in the list of conversations', async () => {
    const memories = async (sessionId?: string) =>
      (
        await agentMemories()
          .find({ userId: owner, ...(await availableTo(owner, teamId, sessionId)) })
          .toArray()
      ).map((row) => row.conversationId)
    const listed = async (reservedFrom?: string) =>
      JSON.stringify(
        (await getConversations(owner, { teamId, limit: 50, reservedFrom })).conversations,
      )

    expect(await memories(plain.sessionId)).toEqual([plain.sessionId])
    expect(await listed(plain.sessionId)).not.toContain(page.sessionId)
    expect(await listed(plain.sessionId)).toContain(`${TEXT} ${plain.sessionId}`)
    for (const allowed of [undefined, page.sessionId, held.sessionId]) {
      expect(await memories(allowed)).toContain(page.sessionId)
      expect(await listed(allowed)).toContain(`${TEXT} ${page.sessionId}`)
    }
  })

  test('a copy kept in no team is hidden too, and other teams see nothing of it', async () => {
    const copy = randomUUID()

    await markPage({ teamId: '', userId: owner }, [copy])
    expect((await reservedViewFor(teamId, plain.sessionId)).hide).toContain(copy)
    expect((await reservedViewFor(new ObjectId().toHexString(), '')).hide).not.toContain(
      page.sessionId,
    )
  })

  test('a helper job starts under the rule, and one of a Bot that read nothing does not', async () => {
    const helper = async (sessionId: string) => {
      const source = (await agentConversations().findOne({ sessionId })) as AgentConversation
      const actor = { userId: owner, teamId, sessionId, locale: 'en' }

      return (await prepareThread(actor, source, 'Do it', 'Helper', {})).threadId
    }
    const [closed, open] = [await helper(page.sessionId), await helper(plain.sessionId)]

    expect(await holdPage([closed, open])).toEqual(new Set([closed]))
    await expect(setGeneralAccess(closed, 'view')).rejects.toMatchObject({
      code: 'plugin_private_history',
    })
    expect((await reservedViewFor(teamId, plain.sessionId)).hide).toContain(closed)
    expect((await reservedViewFor(teamId, closed)).hide).toEqual([])
  })

  test('history sent with a chat message keeps the rule, and does not enter a shared chat', async () => {
    const [copy, fresh, shared] = [randomUUID(), randomUUID(), randomUUID()]

    await send(copy, page.messageId)
    await send(fresh, randomUUID())
    await send(shared, randomUUID())
    expect(await holdPage([copy, fresh, shared])).toEqual(new Set([copy]))
    await agentConversations().updateOne({ sessionId: shared }, { $set: { generalAccess: 'view' } })
    await expect(send(shared, page.messageId)).rejects.toMatchObject({ code: 'plugin_private_bot' })
    expect(await agentMessages().countDocuments({ sessionId: shared })).toBe(1)
  })

  test('a copy from before the page was read goes on as it was, until something newer enters it', async () => {
    const [source, mine, shared] = [await bot(), randomUUID(), randomUUID()]

    await send(mine, source.messageId)
    await send(shared, source.messageId)
    await agentConversations().updateOne({ sessionId: shared }, { $set: { generalAccess: 'view' } })
    await markPage({ teamId, userId: owner }, [source.sessionId])
    await agentMessages().insertOne({
      sessionId: source.sessionId,
      userId: owner,
      messageId: 'after-the-page',
      index: 1,
      role: 'assistant',
      parts: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    for (const copy of [mine, shared]) {
      await send(copy, source.messageId, randomUUID())
      expect(await agentMessages().countDocuments({ sessionId: copy })).toBe(2)
    }
    expect(await holdPage([mine, shared])).toEqual(new Set())
    await expect(send(shared, source.messageId, 'after-the-page')).rejects.toMatchObject({
      code: 'plugin_private_bot',
    })
    await send(mine, source.messageId, 'after-the-page')
    expect(await holdPage([mine, shared])).toEqual(new Set([mine]))
  })

  test('a Bot whose older copy read a page goes on as it was', async () => {
    const [original, copy] = [await bot(), randomUUID()]

    await send(copy, original.messageId)
    await markPage({ teamId, userId: owner }, [copy])
    await send(original.sessionId, original.messageId, randomUUID())
    expect(await holdPage([original.sessionId, copy])).toEqual(new Set([copy]))
  })
})
