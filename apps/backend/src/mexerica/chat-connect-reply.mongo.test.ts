import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { replyText, resolveByReply, withoutFreeConnectReplies } from './chat-connect-reply'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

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

  test('a card not on the list yet is never removed by a reply that raced it', async () => {
    expect(await resolveByReply(sessionId, userId, 'later', 'Not now')).toBe(false)
    await agentConversations().updateOne({ sessionId, userId }, {
      $push: { inputRequests: open('later', { mexericaConnect: {} }) },
    } as never)
    expect(await openIds()).toEqual(['plain', 'card', 'card-2', 'later'])
  })

  test('a queued free reply to a connect card is not listed as its answer; an option or a plain card is', async () => {
    const queued = (id: string, text: string) =>
      ({
        id: `m-${id}-${text}`,
        chat: {
          decisionReplyTo: id,
          message: { id: 'm', role: 'user', parts: [{ type: 'text', text }] },
        },
      }) as unknown as PendingUserMessage
    const answers = new Map([
      ['card', queued('card', 'I connected it')],
      ['card-2', queued('card-2', 'Not now')],
      ['plain', queued('plain', 'anything')],
    ])

    expect([...(await withoutFreeConnectReplies(userId, sessionId, answers)).keys()]).toEqual([
      'card-2',
      'plain',
    ])
    expect(
      await withoutFreeConnectReplies(new ObjectId().toHexString(), sessionId, answers),
    ).toEqual(answers)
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
