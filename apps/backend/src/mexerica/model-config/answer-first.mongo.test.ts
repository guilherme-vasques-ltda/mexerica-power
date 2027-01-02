// The owner's message goes before an introduction that has said nothing. Against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { closeDb, connectDb } from '@/lib/db'

import { answerFirst, introductionId } from './answer-first'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentRun } from '@/routes/agent/types'

const OWNER = new ObjectId().toHexString()

describe.skipIf(!process.env.TEST_MONGODB_URI)('a new Bot whose owner writes first', () => {
  const chats: string[] = []

  beforeAll(() => connectDb())
  afterEach(() => agentRuns.clear())
  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $in: chats } })
    await closeDb()
  })

  async function write(sessionId: string, message: Record<string, unknown>) {
    chats.push(sessionId)
    await agentMessages().insertOne({
      sessionId,
      messageId: new ObjectId().toHexString(),
      index: 0,
      parts: [],
      createdAt: new Date(),
      ...message,
    } as never)
  }

  async function newBot({ running = true, turn = 'introduction', setup = 'active' } = {}) {
    const sessionId = new ObjectId().toHexString()
    const chatId = `${sessionId}-chat`
    const bot = { userId: OWNER, sessionId, botOnboarding: setup } as unknown as AgentConversation

    await write(sessionId, {
      role: 'user',
      messageId: turn === 'introduction' ? introductionId(sessionId) : `${sessionId}-post`,
    })
    if (running)
      agentRuns.set(sessionId, {
        userId: OWNER,
        sessionId,
        streamId: sessionId,
        createdAt: Date.now(),
        done: false,
      } as unknown as AgentRun)
    const stopped: string[] = []
    const first = (stops = async () => true) =>
      answerFirst(bot, chatId, async (_userId, id) => {
        stopped.push(id)

        return stops()
      })

    return { sessionId, chatId, stopped, first }
  }

  test('a silent introduction stops for the message', async () => {
    const { sessionId, stopped, first } = await newBot()

    expect(await first()).toBe(true)
    expect(stopped).toEqual([sessionId])
  })

  test('an introduction already in the chat goes on', async () => {
    const { sessionId, chatId, stopped, first } = await newBot()

    await write(chatId, { role: 'assistant', metadata: { sender: { id: sessionId } } })
    expect(await first()).toBe(false)
    expect(stopped).toEqual([])
  })

  test.each([
    ['a turn on another message', { turn: 'post' }],
    ['a Bot with no turn running', { running: false }],
    ['a Bot already set up', { setup: 'done' }],
  ])('%s is never stopped', async (_label, over) => {
    const { stopped, first } = await newBot(over)

    expect(await first()).toBe(false)
    expect(stopped).toEqual([])
  })

  test('a stop that fails leaves the message to the running turn', async () => {
    const { first } = await newBot()

    expect(await first(() => Promise.reject(new Error('unreachable')))).toBe(false)
  })
})
