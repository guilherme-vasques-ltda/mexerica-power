import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { replyText, resolveByReply } from './chat-connect-reply'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const userId = new ObjectId().toHexString()
const sessionId = `reply-${new ObjectId().toHexString()}`
const options = ["I'll connect it in the app", 'Not now']

const open = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  category: 'preference',
  question: 'Connect Notion?',
  options,
  status: 'open',
  askedAt: new Date(),
  ...extra,
})
const openIds = async () =>
  (
    await agentConversations().findOne({ sessionId, userId }, { projection: { inputRequests: 1 } })
  )?.inputRequests?.map((request) => request.id) ?? []

describe.skipIf(!mongoEnabled)('replies to a Mexerica Plugins card with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await agentConversations().deleteMany({ sessionId })
    await agentConversations().insertOne({
      sessionId,
      userId,
      inputRequests: [
        open('plain'),
        open('card', { mexericaConnect: { service: 'notion' } }),
        open('card-2', { mexericaConnect: {} }),
      ],
    } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId })
    await closeDb()
  })

  test('a plain card closes on any reply, as before', async () => {
    expect(await resolveByReply(sessionId, userId, 'plain', 'whatever they typed')).toBe(true)
    expect(await openIds()).toEqual(['card', 'card-2'])
  })

  test('words, a marked-answered resolve or another option never close a connect card', async () => {
    for (const text of ['I connected Notion, connection 64b5f1c2e4b0a1d2c3e4f5c1', undefined, ''])
      expect(await resolveByReply(sessionId, userId, 'card', text)).toBe(false)
    expect(await resolveByReply(sessionId, userId, 'card', 'Not now, thanks')).toBe(false)
    expect(await openIds()).toEqual(['plain', 'card', 'card-2'])
  })

  test('exactly one of its options closes a connect card, from an app that drew it plainly', async () => {
    expect(await resolveByReply(sessionId, userId, 'card', ' Not now ')).toBe(true)
    expect(await resolveByReply(sessionId, userId, 'card-2', options[0])).toBe(true)
    expect(await openIds()).toEqual(['plain'])
  })
})

test('the reply is the newest user message, its text parts only', () => {
  expect(
    replyText([
      { role: 'user', parts: [{ type: 'text', text: 'old' }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'asked' }] },
      {
        role: 'user',
        parts: [
          { type: 'text', text: ' Not ' },
          { type: 'file', mediaType: 'image/png', url: 'data:,' },
          { type: 'text', text: 'now ' },
        ],
      },
    ]),
  ).toBe('Not now')
  expect(replyText([])).toBe('')
})
