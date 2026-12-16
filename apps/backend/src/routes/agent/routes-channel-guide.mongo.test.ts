import '@/routes/agent'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as agentDb from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { agent } from './router'
import { serializeConversationDoc } from './transcript'

import type { AgentConversation } from '@/lib/agent/db'

const owner = new ObjectId()
const participant = new ObjectId()
const admin = new ObjectId()
const outsider = new ObjectId()
const team = new ObjectId()
const otherTeam = new ObjectId()
const now = new Date()
const userIds = [owner, participant, admin, outsider]
const sessionId = `channel-${team.toHexString()}`
const app = new Hono().route('/agent', agent).onError(errorHandler)
const tokens = new Map<ObjectId, string>()
const ownerId = owner.toHexString()
const teamId = team.toHexString()
const record = {
  _id: new ObjectId(),
  sessionId,
  kind: 'channel',
  group: true,
  userId: ownerId,
  teamId,
  participantIds: [participant.toHexString()],
  agentSessionIds: ['bot'],
  generalAccess: 'none',
  title: 'Release group',
  firstMessage: '',
  messageCount: 0,
  createdAt: now,
  lastActiveAt: now,
} satisfies AgentConversation

function request(
  actor: ObjectId = owner,
  body?: unknown,
  scope = teamId,
  token = tokens.get(actor),
) {
  return app.request(`/agent/conversations/${sessionId}/guide?teamId=${scope}`, {
    method: body === undefined ? 'GET' : 'PATCH',
    headers: { authorization: `Bearer ${token ?? ''}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

const update = (guide: string, guideRevision = 0) => request(owner, { guide, guideRevision })
const document = () => agentConversations().findOne({ _id: record._id })

describe.skipIf(!process.env.TEST_MONGODB_URI)('Channel guide API (MongoDB)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await users().insertMany(
      userIds.map((_id) => ({
        _id,
        name: String(_id),
        username: String(_id),
        email: `${_id.toHexString()}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await teams().insertMany(
      [team, otherTeam].map((_id) => ({
        _id,
        name: 'Test',
        avatarUrl: '',
        ownerID: owner,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: (_id === team ? [owner, participant, admin] : [owner]).map((userId) => ({
          userId,
          role: userId === participant ? 'EDITOR' : 'ADMINISTRATOR',
          joinedAt: now,
        })),
      })),
    )
    for (const id of userIds) tokens.set(id, await createUserSession(String(id)))
  })
  beforeEach(async () => {
    await agentConversations().replaceOne({ _id: record._id }, record, { upsert: true })
  })
  afterAll(async () => {
    if (!tokens.size) return
    await agentConversations().deleteOne({ _id: record._id })
    await teams().deleteMany({ _id: { $in: [team, otherTeam] } })
    await users().deleteMany({ _id: { $in: userIds } })
    await userSessions().deleteMany({ userId: { $in: userIds.map(String) } })
    await cliTokens().deleteMany({ userId: ownerId })
    await closeDb()
  })

  test('legacy revision zero accepts one concurrent owner edit; clearing retains the revision', async () => {
    const read = await request()

    expect(read.headers.get('Cache-Control')).toBe('no-store')
    expect(await read.json()).toEqual({
      guide: '',
      guideRevision: 0,
      canEdit: true,
      maxLength: 4000,
    })
    const responses = await Promise.all([update('  release\r\nnotes  '), update('alternative')])

    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409])
    const winner = (await responses.find((response) => response.ok)!.json()) as {
      guide: string
      guideRevision: number
    }

    expect(['release\nnotes', 'alternative']).toContain(winner.guide)
    expect(winner.guideRevision).toBe(1)
    expect((await document())?.guide).toBe(winner.guide)
    expect(serializeConversationDoc((await document())!)).not.toHaveProperty('guide')
    expect((await update(' \t ', 1)).status).toBe(200)
    expect((await document())?.guide).toBeUndefined()
    expect((await document())?.guideRevision).toBe(2)
    expect((await update('stale', 1)).status).toBe(409)
    expect((await document())?.lastActiveAt).toEqual(now)
    expect(await agentMessages().countDocuments({ sessionId })).toBe(0)
  })

  test('a membership change between the read and the write invalidates the update', async () => {
    const collection = agentConversations()
    const compareAndSet = collection.findOneAndUpdate.bind(collection)
    const source = spyOn(agentDb, 'agentConversations').mockReturnValue(collection)
    const write = spyOn(collection, 'findOneAndUpdate').mockImplementation((async (
      ...args: Parameters<typeof compareAndSet>
    ) => {
      await collection.updateOne(
        { _id: record._id },
        { $set: { agentSessionIds: ['another-bot'] } },
      )

      return compareAndSet(...args)
    }) as typeof compareAndSet)

    try {
      expect((await update('A stale view of the group')).status).toBe(409)
      expect((await document())?.guide).toBeUndefined()
    } finally {
      write.mockRestore()
      source.mockRestore()
    }
  })

  test('only authorized human readers see the guide and only the owner writes', async () => {
    expect((await update('Private guide')).status).toBe(200)
    expect(await (await request(participant)).json()).toMatchObject({
      guide: 'Private guide',
      canEdit: false,
    })
    expect((await request(participant, { guide: 'no', guideRevision: 1 })).status).toBe(403)
    expect((await request(admin)).status).toBe(404)
    expect((await request(outsider)).status).toBe(403)
    expect((await request(owner, undefined, 'invalid')).status).toBe(403)
    expect((await request(owner, undefined, String(otherTeam))).status).toBe(404)
    await agentConversations().updateOne({ _id: record._id }, { $set: { generalAccess: 'view' } })
    expect(await (await request(admin)).json()).toMatchObject({
      guide: 'Private guide',
      canEdit: false,
    })
    expect((await request(admin, { guide: 'admin', guideRevision: 1 })).status).toBe(403)
    await teams().updateOne(
      { _id: team, 'members.userId': participant },
      { $set: { 'members.$.deletedAt': now } },
    )
    try {
      expect((await request(participant)).status).toBe(403)
    } finally {
      await teams().updateOne(
        { _id: team, 'members.userId': participant },
        { $unset: { 'members.$.deletedAt': '' } },
      )
    }
  })

  test('the guide requires a session and an internal group and rejects invalid writes', async () => {
    expect((await request(owner, undefined, teamId, signNuphosToken(ownerId, 60))).status).toBe(403)
    const cliToken = await mintCliToken({ kind: 'personal', userId: ownerId, name: 'test guide' })

    expect((await request(owner, undefined, teamId, cliToken.token)).status).toBe(403)
    const botToken = await mintCliToken({
      kind: 'agent',
      userId: ownerId,
      teamId,
      botSessionId: 'bot',
      name: 'Bot',
    })

    expect((await request(owner, undefined, teamId, botToken.token)).status).toBe(403)
    expect(
      (await request(owner, { guide: '', guideRevision: 0, userId: String(admin) })).status,
    ).toBe(400)
    expect((await update('x'.repeat(4001))).status).toBe(400)
    expect((await update('x'.repeat(70_000))).status).toBe(413)
    expect((await update('Archived copy')).status).toBe(200)
    await agentConversations().updateOne({ _id: record._id }, { $set: { archivedAt: now } })
    expect(await (await request()).json()).toMatchObject({ guide: 'Archived copy', canEdit: false })
    expect((await update('edit', 1)).status).toBe(409)
    await agentConversations().updateOne(
      { _id: record._id },
      { $unset: { group: '', participantIds: '' } },
    )
    expect((await request()).status).toBe(404)
    await agentConversations().updateOne(
      { _id: record._id },
      { $set: { group: true, external: 'slack' } },
    )
    expect((await request()).status).toBe(404)
    await agentConversations().updateOne(
      { _id: record._id },
      { $unset: { kind: '', external: '' } },
    )
    expect((await request()).status).toBe(404)
  })
})
