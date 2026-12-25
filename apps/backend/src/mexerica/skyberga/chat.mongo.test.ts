// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { getConversations } from '@/lib/agent/db/conversations-list'
import { claimBotAvatar } from '@/lib/agent/db/maintenance'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { openSkybergaChat, setupSkybergaChatIndex } from './chat'
import { skybergaChatOf } from './chat-marker'

const runtime = {
  resolveRuntime: async () => ({ agentRuntime: 'claude-code' as const, runtimeId: 'mine' }),
}
const scope = () => ({
  teamId: new ObjectId().toHexString(),
  userId: randomUUID(),
  deviceId: 'mac',
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('Skyberga chat on a real database', () => {
  beforeAll(async () => {
    await connectDb()
    await setupSkybergaChatIndex()
  })
  afterAll(async () => {
    await closeDb()
  })

  test('simultaneous first opens keep one chat for each computer', async () => {
    const mac = scope()
    const opened = await Promise.all(
      Array.from({ length: 12 }, () => openSkybergaChat(mac, 'pt-BR', runtime)),
    )
    const other = await openSkybergaChat({ ...mac, deviceId: 'other' }, 'pt-BR', runtime)
    const ids = new Set(opened.map(({ conversationId }) => conversationId))

    expect(ids.size).toBe(1)
    expect(ids.has(other.conversationId)).toBe(false)
    expect(await agentConversations().countDocuments({ userId: mac.userId })).toBe(2)
    expect(await skybergaChatOf(other.conversationId)).toEqual({ ...mac, deviceId: 'other' })
  })

  test('it is in no list, not even the one of what waits on the person, and never becomes a Bot', async () => {
    const mac = scope()
    const { conversationId } = await openSkybergaChat(mac, 'en', runtime)

    await agentConversations().insertOne({
      ...(await agentConversations().findOne(
        { sessionId: conversationId },
        { projection: { _id: 0, skybergaChat: 0 } },
      ))!,
      sessionId: 'ordinary-' + mac.userId,
    })
    const listed = await getConversations(mac.userId, { teamId: mac.teamId })

    expect(listed.conversations.map(({ sessionId }) => sessionId)).toEqual([
      'ordinary-' + mac.userId,
    ])
    expect(await claimBotAvatar(conversationId, 'face', mac.userId, true)).toBe(false)
    expect(await skybergaChatOf('ordinary-' + mac.userId)).toBeNull()
  })
})
