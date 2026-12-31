import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  agentConversations,
  consumeConversationRetracted,
  markConversationRetracted,
} from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'

describe.skipIf(!process.env.TEST_MONGODB_URI)('restoring an unsent retraction notice', () => {
  const teamId = new ObjectId().toHexString()
  const sessionId = new ObjectId().toHexString()
  const key = { teamId, sessionId }

  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({ ...key, userId: 'owner' } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteOne(key)
    await closeDb()
  })

  test('only the same team receives the notice, once', async () => {
    await markConversationRetracted(sessionId, 'another-team')
    expect(await consumeConversationRetracted(sessionId, teamId)).toBe(false)
    await markConversationRetracted(sessionId, teamId)
    expect(await consumeConversationRetracted(sessionId, 'another-team')).toBe(false)
    expect(await consumeConversationRetracted(sessionId, teamId)).toBe(true)
    expect(await consumeConversationRetracted(sessionId, teamId)).toBe(false)
  })

  test('a newer retraction keeps its original timestamp', async () => {
    const at = new Date(123456789)

    await agentConversations().updateOne(key, { $set: { claudeCodePreviewRetractedAt: at } })
    await markConversationRetracted(sessionId, teamId)
    const filter = { ...key, claudeCodePreviewRetractedAt: at }

    expect(await agentConversations().countDocuments(filter)).toBe(1)
  })
})
