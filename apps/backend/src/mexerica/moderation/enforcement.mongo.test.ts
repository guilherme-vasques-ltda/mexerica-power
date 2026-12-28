import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { enforceDecision } from './enforcement'
import { withoutModeratedMessages } from './transcript'

import type { AgentConversation } from '@/lib/agent/db/shared'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date()
const sessionId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const scope = { sessionId, userId, teamId }

describe.skipIf(!enabled)('private moderation actions', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await agentConversations().deleteOne(scope)
    await agentMessages().deleteMany(scope)
    await closeDb()
  })

  test('removes exactly the selected message and refuses to restore it from a later transcript write', async () => {
    await agentConversations().insertOne({
      ...scope,
      kind: 'channel',
      title: 'Synthetic conversation',
      firstMessage: 'Synthetic reported message',
      messageCount: 2,
      lastActiveAt: now,
      createdAt: now,
      updatedAt: now,
    } as AgentConversation)
    const rowId = new ObjectId()
    const post = {
      id: 'reported',
      role: 'user' as const,
      parts: [{ type: 'text', text: 'Synthetic reported message' }],
    }
    const neighbour = {
      id: 'other',
      role: 'user' as const,
      parts: [{ type: 'text', text: 'Another synthetic message' }],
    }

    await agentMessages().insertMany(
      [post, neighbour].map(({ id, role, parts }, index) => ({
        ...scope,
        _id: index === 0 ? rowId : new ObjectId(),
        messageId: id,
        role,
        parts,
        index,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const target = {
      kind: 'message' as const,
      bot: false,
      conversationId: sessionId,
      messageId: post.id,
      rowId: rowId.toHexString(),
      ownerId: userId,
    }

    await enforceDecision(target, 'remove_message', 'operator', now)
    expect((await agentMessages().findOne({ _id: rowId }))?.parts).toEqual([])
    expect((await agentMessages().findOne({ ...scope, messageId: neighbour.id }))?.parts).toEqual(
      neighbour.parts,
    )
    const sync = await withoutModeratedMessages({
      ...scope,
      title: 'Synthetic conversation',
      firstMessage: 'Synthetic reported message',
      messages: [post, neighbour],
    })

    expect(sync.messages).toEqual([neighbour])
    expect(sync.firstMessage).toBe('')
  })
})
