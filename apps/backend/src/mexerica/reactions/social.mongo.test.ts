// The social reaction against a real server. Runs when TEST_MONGODB_URI is set,
// with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { reactInsteadOfTurn } from './social'

import type { SocialTurn } from './social'

const OWNER = new ObjectId().toHexString()
const GUEST = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const at = (hour: number) => new Date(Date.UTC(2026, 11, 5, hour))
const deps = (hour: number) => ({
  enabled: () => true,
  store: { botReactions: () => Promise.resolve(true), setBotReactions: () => Promise.resolve() },
  now: () => new Date(Date.now() + hour * 60 * 60 * 1000),
})
let index = 1

async function send(messageId: string, text: string, sender = OWNER): Promise<SocialTurn> {
  await agentMessages().insertOne({
    sessionId: BOT,
    userId: OWNER,
    messageId,
    index: index++,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: sender, displayName: 'x' },
      source: 'nuphos',
      sentAt: at(0).toISOString(),
    },
    createdAt: at(0),
    updatedAt: at(0),
  } as never)

  return {
    sessionId: BOT,
    userId: OWNER,
    actorUserId: sender,
    humanTurn: true,
    messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
  }
}

const reactionsOf = async (messageId: string) =>
  (await agentMessages().findOne({ sessionId: BOT, messageId }))?.reactions?.map((r) => ({
    emoji: r.emoji,
    by: r.by,
  }))

describe.skipIf(!process.env.TEST_MONGODB_URI)('the social reaction on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      sessionId: BOT,
      userId: OWNER,
      teamId: new ObjectId().toHexString(),
      title: 'Berga',
      firstMessage: '',
      messageCount: 1,
      createdAt: at(0),
      lastActiveAt: at(0),
    })
    await agentMessages().insertOne({
      sessionId: BOT,
      userId: OWNER,
      messageId: 'reply',
      index: 0,
      role: 'assistant',
      parts: [{ type: 'text', text: 'Pronto, publiquei a página.' }],
      createdAt: at(0),
      updatedAt: at(0),
    } as never)
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: BOT })
    await agentConversations().deleteMany({ sessionId: BOT })
    await closeDb()
  })

  test('the bot reacts on the stored note, as itself', async () => {
    expect(await reactInsteadOfTurn(await send('m1', 'valeu!'), deps(0))).toBe(true)
    expect(await reactionsOf('m1')).toEqual([
      { emoji: '🙏', by: { type: 'agent', id: BOT, name: 'Berga' } },
    ])
  })

  test('one greeting per person in 12 hours, each person their own', async () => {
    expect(await reactInsteadOfTurn(await send('m2', 'oi', GUEST), deps(0))).toBe(true)
    expect(await reactInsteadOfTurn(await send('m3', 'bom dia'), deps(0))).toBe(true)
    expect(await reactInsteadOfTurn(await send('m4', 'oi'), deps(1))).toBe(false)
    expect(await reactInsteadOfTurn(await send('m5', 'boa noite'), deps(13))).toBe(true)
    expect(await reactionsOf('m4')).toBeUndefined()
    expect((await reactionsOf('m5'))?.[0]?.emoji).toBe('🌙')
  })
})
