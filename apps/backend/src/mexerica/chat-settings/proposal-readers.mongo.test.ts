import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { getConversationTranscriptForAgent, getConversationWithMessages } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const MATE = new ObjectId().toHexString()
const task = `shared-${new ObjectId().toHexString()}`

describe.skipIf(!process.env.TEST_MONGODB_URI)('stored settings steps, on a real database', () => {
  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(TEAM, OWNER, MATE)
    await agentConversations().insertOne({
      sessionId: task,
      teamId: TEAM,
      userId: OWNER,
      title: 'Orders',
      visibility: 'team',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    await agentMessages().insertOne({
      sessionId: task,
      userId: OWNER,
      messageId: 'm',
      index: 0,
      role: 'assistant',
      parts: [
        { type: 'text', text: 'I propose this.' },
        {
          type: 'tool-mexerica_settings_propose',
          toolCallId: 'a',
          input: { setting: 'bot.instructions', value: 'New private brief.' },
        },
      ],
      createdAt: new Date(),
    } as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await agentMessages().deleteMany({ sessionId: task })
    await removeTestTeam(TEAM)
    await closeDb()
  })

  test('a conversation stored before is read without the proposed instructions', async () => {
    const screen = await getConversationWithMessages(task, MATE, TEAM)
    const tail = await getConversationWithMessages(task, MATE, TEAM, { tail: 5 })
    const agent = await getConversationTranscriptForAgent(MATE, {
      teamId: TEAM,
      sessionId: task,
      includeToolDetails: true,
    })

    for (const seen of [screen, tail, agent]) {
      expect(JSON.stringify(seen)).toContain('I propose this.')
      expect(JSON.stringify(seen)).toContain('bot.instructions')
      expect(JSON.stringify(seen)).not.toContain('private brief')
    }
  })
})
