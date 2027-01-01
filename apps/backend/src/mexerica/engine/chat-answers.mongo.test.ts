import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { withChatAnswers } from './chat-answers'
import { ENGINE } from './report'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

const userId = new ObjectId().toHexString()
const bot = randomUUID()
const chat = randomUUID()
const moved = {
  sessionId: bot,
  agentRuntime: 'pi' as const,
  mexericaPiMove: { runtimeId: 'engine' },
}
const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 12, minute)).toISOString()

const wake = (minute: number, text: string, channel = chat): UIMessage => ({
  id: randomUUID(),
  role: 'user',
  parts: [{ type: 'text', text }],
  metadata: {
    version: 1,
    sender: { type: 'system', id: `channel:${channel}`, displayName: 'Chat' },
    source: 'agent.resource',
    sentAt: at(minute),
  },
})
const ok = (): UIMessage => ({
  id: randomUUID(),
  role: 'assistant',
  parts: [{ type: 'text', text: 'ok' }],
})
let index = 0
const post = (minute: number, text: string, more: Partial<AgentMessage> = {}, runtime = ENGINE) =>
  agentMessages().insertOne({
    sessionId: chat,
    userId,
    messageId: randomUUID(),
    index: index++,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'agent', id: bot, displayName: 'Bot', agentRuntime: runtime },
      source: 'agent.thread',
      sourceSessionId: bot,
      sentAt: at(minute),
    },
    createdAt: new Date(),
    ...more,
  } as AgentMessage)
const said = (messages: UIMessage[]) =>
  messages
    .filter(({ role }) => role === 'assistant')
    .map(({ parts }) =>
      parts.flatMap((part) => ('input' in part ? [(part.input as { text: string }).text] : [])),
    )

describe.skipIf(!process.env.TEST_MONGODB_URI)('what the built-in AI answered in its chats', () => {
  beforeAll(connectDb)
  beforeEach(async () => {
    await agentMessages().deleteMany({ userId })
  })
  afterAll(async () => {
    await agentMessages().deleteMany({ userId })
    await closeDb()
  })

  test('each answer goes on the turn that gave it, once', async () => {
    await post(1, 'first')
    await post(3, 'second')
    await post(4, 'and more')
    const messages = [wake(0, 'one'), ok(), wake(2, 'two'), ok(), wake(5, 'three')]
    const told = await withChatAnswers(moved, messages)

    expect(said(told)).toEqual([['first'], ['second', 'and more']])
    expect(said(messages)).toEqual([[], []])
  })

  test('what Pi said, what was removed and what another chat holds stay out', async () => {
    await post(1, 'by Pi', {}, 'pi')
    await post(1, 'removed', { moderationRemovedAt: new Date() })
    await post(1, 'its author is gone', { textRemovedAt: new Date() })
    await post(1, 'elsewhere', { sessionId: randomUUID() })
    expect(said(await withChatAnswers(moved, [wake(0, 'one'), ok()]))).toEqual([[]])
  })

  test('an Agent that was never on the built-in AI is left as it is', async () => {
    await post(1, 'first')
    const messages = [wake(0, 'one'), ok()]

    expect(await withChatAnswers({ sessionId: bot, agentRuntime: 'pi' }, messages)).toBe(messages)
  })
})
