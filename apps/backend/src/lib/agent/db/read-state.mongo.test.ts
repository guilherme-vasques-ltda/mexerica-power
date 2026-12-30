// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { firstUnreadReplyPosition } from '@/mexerica/reopen-unread-reply/position'
import { pushSignals } from '@/mexerica/push-read/signals'
import { closeDb, connectDb } from '@/lib/db'

import {
  bumpConversationActivity,
  markConversationRead,
  conversationReadState,
  countUnreadConversations,
} from './read-state'
import { agentConversations, agentMessages } from './shared'

const teamId = randomUUID()
const userId = randomUUID()
const id = (name: string) => `${teamId}-${name}`
const seed = (name: string, fields = {}) =>
  agentConversations().insertOne({
    sessionId: id(name),
    teamId,
    userId,
    watcherIds: [userId],
    title: name,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...fields,
  } as never)
const state = async (name: string) =>
  conversationReadState((await agentConversations().findOne({ sessionId: id(name) }))!)

// #3329: a Bot's row showed a second dot for a Task under it.
describe.skipIf(!process.env.TEST_MONGODB_URI)('a Task under a Bot has no unread state', () => {
  beforeAll(async () => {
    await connectDb()
    await seed('bot', { avatar: '07-ada' })
    // Its reply from before this rule is still unread; the next turn reads it too.
    await seed('kid', { parentSessionId: id('bot'), activitySeq: 2, readSeq: 1 })
    // A Task that Task started is the Bot's work too, however deep.
    await seed('grandkid', { parentSessionId: id('kid') })
    await seed('nested-bot', { parentSessionId: id('bot'), avatar: '05-rembrandt' })
    await seed('lead')
    await seed('lead-kid', { parentSessionId: id('lead') })
    // A Bot with a 1:1 chat is listed only as that chat, which is what gets read.
    await seed('chatted-bot', { avatar: '03-hopper', activitySeq: 2 })
    await seed('chat', {
      kind: 'channel',
      agentSessionIds: [id('chatted-bot')],
      avatar: '03-hopper',
    })
    // A Bot only in a group, multi-agent, shared, guest, or external channel still keeps its own row (#7359).
    await seed('group-bot', { avatar: '07-ada', activitySeq: 2 })
    await seed('group-chat', {
      kind: 'channel',
      group: true,
      agentSessionIds: [id('group-bot')],
    })
    await seed('multi-bot', { avatar: '05-rembrandt', activitySeq: 2 })
    await seed('multi-chat', {
      kind: 'channel',
      agentSessionIds: [id('multi-bot'), id('bot')],
    })
    await seed('shared-bot', { avatar: '02-leonardo', activitySeq: 2 })
    await seed('shared-chat', {
      kind: 'channel',
      agentSessionIds: [id('shared-bot')],
      participantIds: ['teammate'],
    })
    await seed('guest-bot', { avatar: '06-vermeer', activitySeq: 2 })
    await seed('guest-chat', {
      userId: 'teammate',
      watcherIds: ['teammate'],
      kind: 'channel',
      agentSessionIds: [id('guest-bot')],
    })
    await seed('external-bot', { avatar: '04-frida', activitySeq: 2 })
    await seed('external-chat', {
      kind: 'channel',
      external: 'slack',
      agentSessionIds: [id('external-bot')],
    })
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test("its turns are activity, read as they happen; everyone else's stay unread", async () => {
    for (const name of ['bot', 'kid', 'grandkid', 'nested-bot', 'lead-kid']) {
      const reply = await bumpConversationActivity(id(name), userId)

      if (name === 'kid' || name === 'grandkid') expect(reply).toBeUndefined()
      else expect(reply).toEqual({ userId, teamId, sessionId: id(name), seq: 1 })
    }

    expect(await state('kid')).toEqual({ activitySeq: 3, readSeq: 3, unread: false })
    expect(await state('grandkid')).toEqual({ activitySeq: 1, readSeq: 1, unread: false })
    for (const name of ['bot', 'nested-bot', 'lead-kid'])
      expect((await state(name)).unread).toBe(true)
    // The badge counts the Bot, the Bot it nested, the ordinary Task's Task, and the five
    // Bots that only appear in non-1:1 channels — not the Bot whose 1:1 chat shows its turns.
    expect((await state('chatted-bot')).unread).toBe(true)
    expect(await countUnreadConversations(userId, teamId)).toBe(8)
  })

  test('concurrent turns keep distinct receipts and a read only covers its own sequence', async () => {
    await seed('direct')
    const sessionId = id('direct')
    const replies = await Promise.all([
      bumpConversationActivity(sessionId, userId),
      bumpConversationActivity(sessionId, userId),
    ])

    expect(new Set(replies.map((r) => r?.seq))).toEqual(new Set([1, 2]))
    await markConversationRead(sessionId, userId, teamId, 1)
    const reply = { userId, teamId, sessionId, seq: 1 }

    expect(await pushSignals.readAt(reply)).toBeNumber()
    expect(await pushSignals.readAt({ ...reply, seq: 2 })).toBeUndefined()
    expect(await state('direct')).toEqual({ activitySeq: 2, readSeq: 1, unread: true })
  })

  test('the first reply follows the server marker and a missing reply never skips to a later one', async () => {
    await seed('positions')
    const sessionId = id('positions')
    const replyIds = ['$first', 'second', 'third']
    const scope = { sessionId, userId }
    const position = async (viewer = userId) =>
      firstUnreadReplyPosition((await agentConversations().findOne(scope))!, viewer)

    try {
      for (const [index, messageId] of replyIds.entries()) {
        await agentMessages().insertOne({
          ...scope,
          messageId,
          index,
          role: 'assistant',
          parts: [{ type: 'text', text: messageId }],
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        await bumpConversationActivity(sessionId, userId, messageId)
      }
      expect(await position()).toEqual({ messageId: '$first', index: 0 })
      expect(await position('someone-else')).toBeUndefined()
      await markConversationRead(sessionId, userId, teamId, 1)
      expect(await position()).toEqual({ messageId: 'second', index: 1 })
      await agentConversations().updateOne(scope, {
        $set: { mexericaUnreadMark: { seq: 2, version: 1 } },
      })
      expect(await position()).toBeUndefined()
      await agentConversations().updateOne(scope, { $unset: { mexericaUnreadMark: '' } })
      await agentMessages().deleteOne({ ...scope, messageId: 'second' })
      expect(await position()).toBeUndefined()
      await markConversationRead(sessionId, userId, teamId, 2)
      expect(await position()).toEqual({ messageId: 'third', index: 2 })
      await markConversationRead(sessionId, userId, teamId, 3)
      await bumpConversationActivity(sessionId, userId)
      await bumpConversationActivity(sessionId, userId, 'third')
      expect(await position()).toBeUndefined()
    } finally {
      await agentMessages().deleteMany(scope)
    }
  })

  test('turns still count when first-unread-reply recording is switched off', async () => {
    await seed('positions-off')
    const sessionId = id('positions-off')
    const enabled = config.mexericaReopenUnreadReply

    config.mexericaReopenUnreadReply = false
    try {
      await bumpConversationActivity(sessionId, userId, 'reply-when-off')
      const row = await agentConversations().findOne({ sessionId })

      expect(row?.activitySeq).toBe(1)
      expect(row?.mexericaReplyPositions).toBeUndefined()
    } finally {
      config.mexericaReopenUnreadReply = enabled
    }
  })
})
