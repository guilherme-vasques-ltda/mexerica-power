// Where a routine's result lands, against a real MongoDB. Runs when TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'

import { tellOwner } from './routine-result'

import type { AgentConversation } from '@/lib/agent/db/shared'

const RESULT = 'Two deadlines this week.'
const OLDER = new Date('2026-12-01T12:00:00Z')
const NEWER = new Date('2026-12-20T12:00:00Z')

describe.skipIf(!process.env.TEST_MONGODB_URI)('the result of a package routine', () => {
  let owner = ''
  let teamId = ''
  let botId = ''

  const conversation = async (fields: Partial<AgentConversation>) => {
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      sessionId,
      userId: owner,
      teamId,
      title: '',
      firstMessage: '',
      messageCount: 0,
      createdAt: OLDER,
      lastActiveAt: OLDER,
      generalAccess: 'none',
      ...fields,
    })

    return sessionId
  }
  const chat = (fields: Partial<AgentConversation> = {}) =>
    conversation({ kind: 'channel', agentSessionIds: [botId], ...fields })
  const routineFrom = (packageChatId: string) =>
    agentTriggers().insertOne({
      _id: new ObjectId(),
      userId: owner,
      teamId,
      name: 'Deadlines',
      triggerType: 'cron',
      cronExpression: '0 9 * * *',
      targetSessionId: botId,
      messageTemplate: 'Prepare the summary.',
      enabled: true,
      packageConnections: [],
      packageChatId,
      createdAt: OLDER,
      updatedAt: OLDER,
    })
  const inTeam = async () => ({
    sessionId: { $in: await agentConversations().distinct('sessionId', { teamId }) },
  })
  const postedIn = async () =>
    (
      await agentMessages()
        .find(await inTeam())
        .toArray()
    )
      .filter((message) => JSON.stringify(message).includes(RESULT))
      .map(({ sessionId }) => sessionId)
  const finish = () => tellOwner({ conversationId: botId, userId: owner }, RESULT)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
  })
  beforeEach(async () => {
    owner = new ObjectId().toHexString()
    teamId = new ObjectId().toHexString()
    botId = await conversation({ title: 'Conta', avatar: '07-ada' })
  })
  afterEach(async () => {
    await agentMessages().deleteMany(await inTeam())
    await agentConversations().deleteMany({ teamId })
    await agentTriggers().deleteMany({ teamId })
  })
  afterAll(() => closeDb())

  test('with two chats, it goes to the one the routine came from', async () => {
    const origin = await chat()

    await chat({ lastActiveAt: NEWER })
    await routineFrom(origin)
    await finish()
    expect(await postedIn()).toEqual([origin])
  })

  test('with two chats and no open origin, it goes to the one used last', async () => {
    await routineFrom(await chat({ archivedAt: NEWER }))
    const last = await chat({ lastActiveAt: NEWER })

    await chat()
    await finish()
    expect(await postedIn()).toEqual([last])
  })

  test('with no chat, it opens one only the owner reads, and the next result goes there', async () => {
    await finish()
    const [opened] = await postedIn()

    expect(opened).toBeString()
    expect(await agentConversations().findOne({ sessionId: opened })).toMatchObject({
      userId: owner,
      teamId,
      kind: 'channel',
      agentSessionIds: [botId],
      generalAccess: 'none',
    })
    await finish()
    expect(await postedIn()).toEqual([opened!, opened!])
  })

  test('it never lands in a chat someone else reads', async () => {
    const other = new ObjectId().toHexString()
    const shared = [
      await chat({ participantIds: [other], lastActiveAt: NEWER }),
      await chat({ generalAccess: 'view', lastActiveAt: NEWER }),
      await chat({ group: true, lastActiveAt: NEWER }),
      await chat({ userId: other, lastActiveAt: NEWER }),
    ]

    await routineFrom(shared[0]!)
    await finish()
    const posted = await postedIn()

    expect(posted).toHaveLength(1)
    expect(shared).not.toContain(posted[0]!)
  })

  test('the Agent of another person posts nothing', async () => {
    await tellOwner({ conversationId: botId, userId: new ObjectId().toHexString() }, RESULT)
    expect(await postedIn()).toEqual([])
  })
})
