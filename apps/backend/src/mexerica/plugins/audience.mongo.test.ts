// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { ownerOnlyBot } from './audience'

import type { AgentConversation } from '@/lib/agent/db/shared'

const teamId = randomUUID()
const owner = randomUUID()
const colleague = randomUUID()
const now = new Date()
const row = (sessionId: string, extra: Partial<AgentConversation> = {}): AgentConversation => ({
  sessionId,
  userId: owner,
  teamId,
  title: sessionId,
  firstMessage: '',
  createdAt: now,
  lastActiveAt: now,
  messageCount: 0,
  generalAccess: 'none',
  ...extra,
})
const scope = { userId: owner, teamId }

describe.skipIf(!process.env.TEST_MONGODB_URI)('Plugins • who reads a Bot’s chats', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  async function bot() {
    const id = randomUUID()
    const chat = randomUUID()

    await agentConversations().insertMany([
      row(id, { avatar: 'bot' }),
      row(chat, { kind: 'channel', agentSessionIds: [id] }),
    ])

    return { id, chat }
  }

  test('reads in the private chat, then a colleague joins a group with the Bot', async () => {
    const { id } = await bot()
    const group = randomUUID()

    expect(await ownerOnlyBot(scope, id)).toBe(true)
    await agentConversations().insertOne(row(group, { kind: 'channel', agentSessionIds: [id] }))
    expect(await ownerOnlyBot(scope, id)).toBe(true)
    await agentConversations().updateOne(
      { sessionId: group },
      { $set: { participantIds: [colleague] } },
    )
    expect(await ownerOnlyBot(scope, id)).toBe(false)
    await agentConversations().updateOne({ sessionId: group }, { $set: { archivedAt: now } })
    expect(await ownerOnlyBot(scope, id)).toBe(true)
  })

  test('team-wide access, a colleague’s room or a colleague’s Bot count as other people', async () => {
    const { id } = await bot()
    const group = randomUUID()

    await agentConversations().insertOne(
      row(group, { kind: 'channel', agentSessionIds: [id], generalAccess: 'reply' }),
    )
    expect(await ownerOnlyBot(scope, id)).toBe(false)
    await agentConversations().updateOne(
      { sessionId: group },
      { $set: { generalAccess: 'none', userId: colleague } },
    )
    expect(await ownerOnlyBot(scope, id)).toBe(false)
    const theirs = randomUUID()

    await agentConversations().insertOne(row(theirs, { avatar: 'bot', userId: colleague }))
    await agentConversations().updateOne(
      { sessionId: group },
      { $set: { userId: owner, agentSessionIds: [id, theirs] } },
    )
    expect(await ownerOnlyBot(scope, id)).toBe(false)
    await agentConversations().updateOne({ sessionId: theirs }, { $set: { userId: owner } })
    expect(await ownerOnlyBot(scope, id)).toBe(true)
  })

  test('another person’s Bot, a missing Bot or another team never pass', async () => {
    const { id } = await bot()

    expect(await ownerOnlyBot({ userId: colleague, teamId }, id)).toBe(false)
    expect(await ownerOnlyBot({ userId: owner, teamId: randomUUID() }, id)).toBe(false)
    expect(await ownerOnlyBot(scope, randomUUID())).toBe(false)
  })
})
