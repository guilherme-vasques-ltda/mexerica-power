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
    const reply = {
      id: 'other',
      role: 'user' as const,
      parts: [{ type: 'text', text: 'Another synthetic message' }],
      metadata: {
        version: 1 as const,
        sender: { type: 'user' as const, id: userId, displayName: 'Test sender' },
        source: 'slack' as const,
        sentAt: now.toISOString(),
        replyTo: { id: post.id, authorName: 'Test author', text: post.parts[0]!.text },
      },
    }
    const { replyTo: _quote, ...attribution } = reply.metadata

    await agentMessages().insertMany(
      ([post, reply] as const).map((message, index) => ({
        ...scope,
        _id: index === 0 ? rowId : new ObjectId(),
        messageId: message.id,
        role: message.role,
        parts: message.parts,
        ...('metadata' in message ? { metadata: message.metadata } : {}),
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
    const storedReply = await agentMessages().findOne({ ...scope, messageId: reply.id })

    expect(storedReply?.parts).toEqual(reply.parts)
    expect(storedReply?.metadata).toEqual(attribution)
    const sync = await withoutModeratedMessages({
      ...scope,
      title: 'Synthetic conversation',
      firstMessage: 'Synthetic reported message',
      messages: [post, reply],
    })

    expect(sync.messages).toEqual([{ ...reply, metadata: attribution }])
    expect(sync.firstMessage).toBe('')
    const append = await withoutModeratedMessages({
      ...scope,
      title: 'Synthetic conversation',
      firstMessage: '',
      messages: [reply],
    })

    expect(append.messages).toEqual([{ ...reply, metadata: attribution }])
  })
})
