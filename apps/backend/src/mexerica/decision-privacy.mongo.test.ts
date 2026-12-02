import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { recordInChannel } from '@/lib/agent/decision-channel-reply'
import { closeDb, connectDb } from '@/lib/db'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'

const userId = randomUUID()
const teamId = randomUUID()
const sessionId = randomUUID()
const asker = { sessionId: randomUUID(), userId, title: 'Fixture agent' } as AgentConversation
const scope = { sessionId, userId }

describe.skipIf(!process.env.TEST_MONGODB_URI)('private decision reply writes', () => {
  beforeAll(async () => {
    await connectDb()
    const now = new Date()

    await agentConversations().insertOne({
      ...scope,
      teamId,
      title: 'Fixture chat',
      firstMessage: '',
      kind: 'channel',
      agentSessionIds: [asker.sessionId],
      generalAccess: 'none',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
    })
  })

  afterAll(async () => {
    await agentMessages().deleteMany(scope)
    await agentConversations().deleteOne(scope)
    await closeDb()
  })

  test('requires the chat to still have only its owner and Bot at the append', async () => {
    const request = {
      id: randomUUID(),
      question: 'Fixture question',
      channelId: sessionId,
    } as InputRequest
    const record = () =>
      recordInChannel(
        asker,
        request,
        { text: 'Fixture answer' },
        { id: userId, displayName: 'Owner' },
        teamId,
      )

    await agentConversations().updateOne(scope, { $set: { participantIds: [randomUUID()] } })
    await record()
    expect(await agentMessages().countDocuments(scope)).toBe(0)
    expect((await agentConversations().findOne(scope))?.messageCount).toBe(0)

    await agentConversations().updateOne(scope, {
      $set: { participantIds: [], generalAccess: 'view' },
    })
    await record()
    expect(await agentMessages().countDocuments(scope)).toBe(0)

    await agentConversations().updateOne(scope, {
      $set: { participantIds: [userId], generalAccess: 'none' },
    })
    await record()
    expect(await agentMessages().countDocuments(scope)).toBe(1)
    expect((await agentConversations().findOne(scope))?.messageCount).toBe(1)
  })
})
