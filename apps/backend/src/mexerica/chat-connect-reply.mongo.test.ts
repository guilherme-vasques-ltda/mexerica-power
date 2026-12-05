import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as db from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { queuedAnswers, takeTurnQueue } from '@/lib/agent/pending-queue'
import { closeDb, connectDb } from '@/lib/db'

import {
  replyText,
  resolveByReply,
  resolveTurnReply,
  steeredReply,
  takenWithReply,
} from './chat-connect-reply'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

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

  test('queued, a free reply settles no connect card nor a card gone; an option after it does', async () => {
    const reply = (id: string, text: string, more: UIMessage['parts'] = []) => ({
      ...buildPendingUserMessage({ renderedText: text, source: 'app', actorUserId: userId }),
      chat: {
        decisionReplyTo: id,
        message: { id: 'm', role: 'user', parts: [{ type: 'text', text }, ...more] },
      } as never,
    })
    const notice = {
      ...buildPendingUserMessage({ renderedText: 'checked answer', source: 'nuphos' }),
      answers: { id: 'gone' },
    } as never

    await clearPendingUserMessages(userId, sessionId)
    for (const message of [
      reply('card', 'I connected it'),
      reply('card', 'Not now'),
      reply('card-2', 'I connected it too'),
      reply('card-2', 'Not now', [{ type: 'file', mediaType: 'image/png', url: 'data:,' }]),
      reply('card-2', 'Not', [{ type: 'text', text: ' now' }]),
      reply('plain', 'anything'),
      reply('gone', 'free words'),
      notice,
    ])
      expect(await enqueuePendingUserMessage(userId, sessionId, message)).toBe(true)
    const answers = await queuedAnswers(userId, sessionId)

    expect(
      Object.fromEntries([...answers].map(([id, message]) => [id, message.renderedText])),
    ).toEqual({ card: 'Not now', plain: 'anything', gone: 'checked answer' })
    await clearPendingUserMessages(userId, sessionId)
  })

  const said = (text: string, id = text) => ({
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text }],
  })
  const reply = (messages: Pick<UIMessage, 'id' | 'role' | 'parts'>[], resume?: unknown) => ({
    sessionId,
    userId,
    humanTurn: true,
    decisionReplyTo: 'card',
    resume,
    messages,
  })

  test('a turn replies only when new and of one message: a resume or a batch closes no connect card', async () => {
    const file = {
      id: 'file',
      role: 'user' as const,
      parts: [{ type: 'file' as const, mediaType: 'image/png', url: 'data:,' }],
    }
    const turn = (messages: Pick<UIMessage, 'id' | 'role' | 'parts'>[], resume?: unknown) =>
      resolveTurnReply(reply(messages, resume), [])

    expect(await turn([said('Not now')], { reason: 'client-tool' })).toBe(false)
    expect(await turn([file, said('Not now')])).toBe(false)
    expect(await turn([said('I connected it'), said('Not now')])).toBe(false)
    expect(await openIds()).toEqual(['plain', 'card', 'card-2'])
    expect(
      await turn([
        said('old'),
        { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'asked' }] },
        said('Not now'),
      ]),
    ).toBe(true)
    expect(await openIds()).toEqual(['plain', 'card-2'])
  })

  test('before the queue is taken only a plain card closes; a connect card waits for the queue', async () => {
    expect(await resolveTurnReply(reply([said('Not now')]))).toBe(false)
    expect(await resolveTurnReply({ ...reply([said('anything')]), decisionReplyTo: 'plain' })).toBe(
      true,
    )
    expect(await resolveTurnReply({ ...reply([said('Not now')]), humanTurn: false }, [])).toBe(
      false,
    )
    expect(await openIds()).toEqual(['card', 'card-2'])
  })

  test('a queued message taken into the turn keeps the connect card open; alone, the option closes it', async () => {
    const take = (turn: ReturnType<typeof reply>) =>
      takeTurnQueue(userId, sessionId, userId).then(takenWithReply('turn', turn))
    const extra = buildPendingUserMessage({
      renderedText: 'and also delete everything',
      source: 'mcp',
      actorUserId: userId,
    })

    await clearPendingUserMessages(userId, sessionId)
    expect(await enqueuePendingUserMessage(userId, sessionId, extra)).toBe(true)
    expect((await take(reply([said('Not now')]))).map(({ id }) => id)).toEqual([extra.id])
    expect(await openIds()).toEqual(['plain', 'card', 'card-2'])
    expect(await take(reply([said('Not now')]))).toEqual([])
    expect(await openIds()).toEqual(['plain', 'card-2'])
  })

  test('once the queue is taken, a failing card read neither loses the queue nor fails the turn', async () => {
    const read = spyOn(db, 'getConversationBySessionId').mockRejectedValue(new Error('db down'))
    const taken = [{ id: 'mcp-1' }] as PendingUserMessage[]

    try {
      expect(await takenWithReply('turn', reply([said('Not now')]))(taken)).toBe(taken)
      expect(read).not.toHaveBeenCalled()
      expect(await takenWithReply('turn', reply([said('Not now')]))([])).toEqual([])
      expect(read).toHaveBeenCalledTimes(1)
    } finally {
      read.mockRestore()
    }
    expect(await openIds()).toEqual(['plain', 'card', 'card-2'])
  })

  test('exactly one of its options closes a connect card, from an app that drew it plainly', async () => {
    expect(await resolveByReply(sessionId, userId, 'card', ' Not now ')).toBe(false)
    expect(await resolveByReply(sessionId, userId, 'card', 'Not now')).toBe(true)
    expect(await resolveByReply(sessionId, userId, 'card-2', options[0])).toBe(true)
    expect(await openIds()).toEqual(['plain'])
  })
})

test('the reply is the newest user message, only when it is one piece of text', () => {
  const ask = [
    { role: 'user' as const, parts: [{ type: 'text' as const, text: 'old' }] },
    { role: 'assistant' as const, parts: [{ type: 'text' as const, text: 'asked' }] },
  ]

  expect(replyText([...ask, { role: 'user', parts: [{ type: 'text', text: 'Not now' }] }])).toBe(
    'Not now',
  )
  expect(
    replyText([
      ...ask,
      {
        role: 'user',
        parts: [
          { type: 'text', text: 'Not ' },
          { type: 'text', text: 'now' },
        ],
      },
    ]),
  ).toBe('')
  expect(
    replyText([
      ...ask,
      {
        role: 'user',
        parts: [
          { type: 'text', text: 'Not now' },
          { type: 'file', mediaType: 'image/png', url: 'data:,' },
        ],
      },
    ]),
  ).toBe('')
  expect(replyText([])).toBe('')
})

test('a steered text replies to a card only when its queued message was that same text', () => {
  const queued = (parts: UIMessage['parts']) =>
    ({ chat: { message: { id: 'm', role: 'user', parts } } }) as unknown as PendingUserMessage

  expect(steeredReply(queued([{ type: 'text', text: 'Not now' }]), 'Not now', '')).toBe('Not now')
  expect(
    steeredReply(
      queued([{ type: 'text', text: 'Not now' }]),
      'Not now',
      '64b5f1c2e4b0a1d2c3e4f5c9',
    ),
  ).toBeUndefined()
  expect(
    steeredReply(
      queued([
        { type: 'text', text: 'Not now' },
        { type: 'file', mediaType: 'image/png', url: 'data:,' },
      ]),
      'Not now',
      '',
    ),
  ).toBeUndefined()
  expect(
    steeredReply(queued([{ type: 'text', text: 'Not now, and more' }]), 'Not now', ''),
  ).toBeUndefined()
  expect(steeredReply({} as PendingUserMessage, 'Not now', '')).toBeUndefined()
})
