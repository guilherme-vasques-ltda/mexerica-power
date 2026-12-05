// The reactions note's read against a real server. Runs when TEST_MONGODB_URI is set,
// with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { newReactionLines, reactedReplies } from './turn-note'

const OWNER = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()
const ROOM = new ObjectId().toHexString()
const ANA = { type: 'user' as const, id: new ObjectId().toHexString(), name: 'Ana' }
const OTHER_BOT = { type: 'agent' as const, id: OTHER, name: 'Outro bot' }
const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 12, minute))
const text = (value: string) => [{ type: 'text', text: value }]

describe.skipIf(!process.env.TEST_MONGODB_URI)('the reactions note on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    const replies = Array.from({ length: 25 }, (_, index) => ({
      sessionId: BOT,
      userId: OWNER,
      messageId: `r${index}`,
      index,
      role: 'assistant' as const,
      parts: text(`reply ${index}`),
      createdAt: at(index),
      updatedAt: at(index),
      // An old reply, far past the last 20, gets a fresh reaction; another an old one.
      ...(index === 0 ? { reactions: [{ emoji: '🎉', by: ANA, at: at(30) }] } : {}),
      ...(index === 1 ? { reactions: [{ emoji: '👍', by: ANA, at: at(2) }] } : {}),
    }))

    await agentMessages().insertMany(replies)
    const post = (messageId: string, sender: string, words: string, index: number) => ({
      sessionId: ROOM,
      userId: OWNER,
      messageId,
      index,
      role: 'user' as const,
      parts: text(words),
      metadata: {
        version: 1 as const,
        sender: { type: 'agent' as const, id: sender, displayName: 'x' },
      },
      createdAt: at(26),
      updatedAt: at(26),
    })

    await agentMessages().insertMany([
      {
        ...post('p1', BOT, 'Posted the build in the room', 0),
        reactions: [
          { emoji: '🚀', by: ANA, at: at(31) },
          { emoji: '👀', by: OTHER_BOT, at: at(31) },
        ],
      },
      {
        ...post('p2', OTHER, 'Another bot post', 1),
        reactions: [{ emoji: '❤️', by: ANA, at: at(31) }],
      },
    ] as never)
    await agentConversations().insertOne({
      sessionId: ROOM,
      userId: OWNER,
      kind: 'channel',
      agentSessionIds: [BOT, OTHER],
      title: 'Room',
      firstMessage: '',
      messageCount: 2,
      createdAt: at(0),
      lastActiveAt: at(0),
    } as never)
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $in: [BOT, ROOM] } })
    await agentConversations().deleteMany({ sessionId: ROOM })
    await closeDb()
  })

  test('people’s fresh reactions on any reply of the bot, and on its posts in its channels', async () => {
    const found = await reactedReplies(BOT, OWNER)

    expect(found.since).toEqual(at(24))
    expect(newReactionLines(found)).toEqual([
      '{"message":"reply 0","reactions":[{"emoji":"🎉","by":"Ana"}]}',
      '{"message":"Posted the build in the room","reactions":[{"emoji":"🚀","by":"Ana"}]}',
    ])
  })

  test('no reply yet, nothing to say', async () => {
    expect(await reactedReplies(new ObjectId().toHexString(), OWNER)).toEqual({
      since: null,
      replies: [],
    })
  })
})
