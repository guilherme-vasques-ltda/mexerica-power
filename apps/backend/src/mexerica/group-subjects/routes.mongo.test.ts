import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { createGroupSubjectRoutes } from '@/routes/agent/routes-group-subjects'

import { ensureGroupSubjectIndexes, groupSubjects } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'

const id = () => new ObjectId().toHexString()
const owner = id()
const member = id()
const stranger = id()
const teamId = id()
const groupId = crypto.randomUUID()
const anotherGroup = crypto.randomUUID()
const direct = crypto.randomUUID()
const topicId = crypto.randomUUID()
const secondTopicId = crypto.randomUUID()
const now = new Date()
const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', c.req.header('x-test-actor') ?? owner)
  if (c.req.header('x-test-agent')) c.set('agentRun', true)
  await next()
})
app.route('/', createGroupSubjectRoutes())
app.onError(errorHandler)

function request(
  channel: string,
  path = '',
  { actor, body, agent }: { actor?: string; body?: unknown; agent?: boolean } = {},
) {
  return app.request(`/conversations/${channel}/group-subjects${path}?teamId=${teamId}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(actor ? { 'x-test-actor': actor } : {}),
      ...(agent ? { 'x-test-agent': 'true' } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const posts = (topic: string) => `/${topic}/messages`

describe.skipIf(!process.env.TEST_MONGODB_URI)('subjects in group conversations', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await ensureGroupSubjectIndexes()
    await users().insertMany(
      [owner, member, stranger].map((userId) => ({
        _id: new ObjectId(userId),
        name: 'Example',
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test group subject team',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [owner, member, stranger].map((userId) => ({
        userId: new ObjectId(userId),
        role: 'ADMINISTRATOR',
        joinedAt: now,
      })),
    })
    const group: AgentConversation = {
      sessionId: groupId,
      userId: owner,
      teamId,
      kind: 'channel',
      group: true,
      title: 'Campaign',
      generalAccess: 'reply',
      participantIds: [member],
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      group,
      { ...group, sessionId: anotherGroup },
      { ...group, sessionId: direct, group: undefined },
    ])
  })

  afterAll(async () => {
    await groupSubjects().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteMany({
      _id: { $in: [owner, member, stranger].map((userId) => new ObjectId(userId)) },
    })
    await closeDb()
  })

  test('routes keep subjects, posts and permission scoped to the live group', async () => {
    const newTopic = { id: topicId, title: 'Planning' }
    const message = { id: crypto.randomUUID(), text: 'A discussion only about planning.' }

    expect((await request(groupId, '', { actor: stranger })).status).toBe(404)
    expect((await request(groupId, '', { agent: true })).status).toBe(404)
    expect((await request(direct)).status).toBe(404)
    const creates = await Promise.all([
      request(groupId, '', { actor: member, body: newTopic }),
      request(groupId, '', { actor: member, body: newTopic }),
    ])

    expect(creates.map((response) => response.status)).toEqual([201, 201])
    expect(
      (await request(groupId, '', { body: { id: secondTopicId, title: 'Budget' } })).status,
    ).toBe(201)
    expect(await (await request(groupId, posts(topicId))).json()).toEqual({
      messages: [],
      next: null,
    })
    expect((await request(anotherGroup, posts(topicId))).status).toBe(404)
    expect((await request(anotherGroup, posts(topicId), { body: message })).status).toBe(404)

    const sends = await Promise.all([
      request(groupId, posts(topicId), { actor: member, body: message }),
      request(groupId, posts(topicId), { actor: member, body: message }),
    ])

    expect(sends.map((response) => response.status)).toEqual([201, 201])
    const answer = await request(groupId, posts(topicId))

    expect(answer.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await answer.json()).toEqual({
      messages: [expect.objectContaining({ text: message.text, senderId: member })],
      next: null,
    })
    expect(await (await request(groupId, posts(secondTopicId))).json()).toEqual({
      messages: [],
      next: null,
    })
    expect(await agentMessages().countDocuments({ sessionId: groupId })).toBe(0)

    await agentConversations().updateOne(
      { sessionId: groupId },
      { $pull: { participantIds: member } },
    )
    expect((await request(groupId, '', { actor: member })).status).toBe(404)
    expect((await request(groupId, posts(topicId), { actor: member, body: message })).status).toBe(
      404,
    )
    await agentConversations().updateOne(
      { sessionId: groupId },
      { $addToSet: { participantIds: member } },
    )
    expect((await request(groupId, posts(topicId), { actor: member })).status).toBe(200)

    await agentConversations().updateOne({ sessionId: groupId }, { $set: { archivedAt: now } })
    expect((await request(groupId, posts(topicId), { body: message })).status).toBe(403)
    expect((await request(groupId, posts(topicId))).status).toBe(200)

    const enabled = config.mexericaGroupSubjects

    config.mexericaGroupSubjects = false
    try {
      expect((await request(groupId)).status).toBe(404)
    } finally {
      config.mexericaGroupSubjects = enabled
    }
  })
})
