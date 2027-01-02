// What decides that a cloud computer's work is done, after which the computer is deleted.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { workDelivered } from './delivered'
import { cloudDeviceId, cloudWorkRuntime } from './device'

import type { AgentConversation } from '@/lib/agent/db/shared'

describe.skipIf(!process.env.TEST_MONGODB_URI)('work on a cloud computer is delivered', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  const owner = { workId: randomUUID(), teamId, userId }
  const delivered = () => workDelivered(userId, cloudDeviceId(owner))
  const add = async (fields: Partial<AgentConversation>) => {
    await agentConversations().insertOne({
      sessionId: randomUUID(),
      teamId,
      userId,
      runtimeId: cloudWorkRuntime(owner),
      title: 'Task',
      createdAt: new Date(),
      lastActiveAt: new Date(),
      mexericaLastTurn: { ended: 'normal' },
      ...fields,
    } as AgentConversation)
  }

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await agentConversations().deleteMany({ teamId })
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('once its turn ended well with nothing left open', async () => {
    expect(await delivered()).toBe(false)
    await add({})
    expect(await delivered()).toBe(true)
  })

  test('not when the last turn failed, was stopped or never ended', async () => {
    for (const mexericaLastTurn of [{ ended: 'error' }, { ended: 'stopped' }, undefined]) {
      await agentConversations().deleteMany({ teamId })
      await add({ mexericaLastTurn } as Partial<AgentConversation>)
      expect(await delivered()).toBe(false)
    }
  })

  test('not while it asks something', async () => {
    const inputRequests = [
      { id: 'q', question: 'Which one?', status: 'open', askedAt: new Date() },
    ] as AgentConversation['inputRequests']

    await add({ inputRequests })
    expect(await delivered()).toBe(false)
  })

  test('not while another Task there is unfinished', async () => {
    await add({})
    await add({ mexericaLastTurn: undefined })
    expect(await delivered()).toBe(false)
  })
})
