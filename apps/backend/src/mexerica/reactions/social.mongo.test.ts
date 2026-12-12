// The social reaction against a real server. Runs when TEST_MONGODB_URI is set,
// with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { remindUnanswered } from '@/lib/agent/channel-unanswered'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { reactInsteadOfTurn } from './social'
import { landed, reactedInChannel, reactInChannelInstead } from './social-channel'

import type { SocialTurn } from './social'

const OWNER = new ObjectId().toHexString()
const GUEST = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const CHAT = new ObjectId().toHexString()
const at = (hour: number) => new Date(Date.UTC(2026, 11, 5, hour))
const deps = (hours: number) => ({
  enabled: () => true,
  store: { botReactions: () => Promise.resolve(true), setBotReactions: () => Promise.resolve() },
  onTeam: () => Promise.resolve(true),
  now: () => new Date(Date.now() + hours * 60 * 60 * 1000),
})
let index = 0

const text = (value: string) => [{ type: 'text', text: value }]
const sender = (type: 'user' | 'agent', id: string) => ({
  version: 1,
  sender: { type, id, displayName: 'x' },
  source: 'nuphos',
  sentAt: at(0).toISOString(),
})

async function store(
  sessionId: string,
  messageId: string,
  role: string,
  words: string,
  metadata?: object,
) {
  await agentMessages().insertOne({
    sessionId,
    userId: OWNER,
    messageId,
    index: index++,
    role,
    parts: text(words),
    ...(metadata ? { metadata } : {}),
    createdAt: at(0),
    updatedAt: at(0),
  } as never)
}

/** The bot answers in its conversation, then the person sends a note. */
async function send(
  messageId: string,
  words: string,
  from = OWNER,
  answered = true,
): Promise<SocialTurn> {
  if (answered) await store(BOT, `reply-${messageId}`, 'assistant', 'Pronto, publiquei.')
  await store(BOT, messageId, 'user', words, sender('user', from))

  return {
    sessionId: BOT,
    userId: OWNER,
    actorUserId: from,
    signedIn: true,
    humanTurn: true,
    messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text: words }] }],
  }
}

const reactionsOf = async (sessionId: string, messageId: string) =>
  (await agentMessages().findOne({ sessionId, messageId }))?.reactions?.map((r) => ({
    emoji: r.emoji,
    by: r.by,
  }))

const conversation = (sessionId: string, extra: object) => ({
  sessionId,
  userId: OWNER,
  teamId: TEAM,
  title: 'Berga',
  firstMessage: '',
  messageCount: 1,
  createdAt: at(0),
  lastActiveAt: at(0),
  ...extra,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('the social reaction on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()

    await agentConversations().insertMany([
      conversation(BOT, {}),
      conversation(CHAT, { kind: 'channel', agentSessionIds: [BOT], title: '' }),
    ] as never)
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $in: [BOT, CHAT] } })
    await agentConversations().deleteMany({ sessionId: { $in: [BOT, CHAT] } })
    await closeDb()
  })

  test('the bot reacts on the stored note, as itself, right after its reply', async () => {
    expect(await reactInsteadOfTurn(await send('m1', 'valeu!'), deps(0))).toBe(true)
    expect(await reactionsOf(BOT, 'm1')).toEqual([
      { emoji: '🙏', by: { type: 'agent', id: BOT, name: 'Berga' } },
    ])
  })

  test('a note after another of the person’s waits for the turn that answers both', async () => {
    await send('m2', 'roda o build')
    expect(await reactInsteadOfTurn(await send('m3', 'valeu', OWNER, false), deps(0))).toBe(false)
    expect(await reactionsOf(BOT, 'm3')).toBeUndefined()
  })

  test('one greeting per person in 12 hours, each person their own', async () => {
    expect(await reactInsteadOfTurn(await send('g1', 'oi', GUEST), deps(0))).toBe(true)
    expect(await reactInsteadOfTurn(await send('g2', 'bom dia'), deps(0))).toBe(true)
    expect(await reactInsteadOfTurn(await send('g3', 'oi'), deps(1))).toBe(false)
    expect(await reactInsteadOfTurn(await send('g4', 'boa noite'), deps(13))).toBe(true)
    expect(await reactionsOf(BOT, 'g3')).toBeUndefined()
    expect((await reactionsOf(BOT, 'g4'))?.[0]?.emoji).toBe('🌙')
  })

  test('in the person’s one-to-one chat with the bot, right after the bot’s post', async () => {
    const channel = await agentConversations().findOne({ sessionId: CHAT })
    const post = (id: string, words: string) => ({
      id,
      text: words,
      metadata: sender('user', OWNER) as never,
      signedIn: true,
    })

    await store(CHAT, 'c1', 'user', 'Pronto, publiquei.', sender('agent', BOT))
    await store(CHAT, 'c2', 'user', 'valeu', sender('user', OWNER))
    expect(
      await reactInChannelInstead({ ...channel!, teamId: TEAM }, post('c2', 'valeu'), deps(0)),
    ).toBe(true)
    expect(await reactionsOf(CHAT, 'c2')).toEqual([
      { emoji: '🙏', by: { type: 'agent', id: BOT, name: 'Berga' } },
    ])
    const read = await agentConversations().findOne({ sessionId: CHAT })

    expect(read?.agentReadIndex?.[BOT]).toBe(index - 1)
    expect(read?.agentReminders?.[BOT]?.index).toBe(index - 1)
    // A turn that was running when the post came ends without a reminder for it.
    const started: unknown[] = []

    await remindUnanswered(
      (await agentConversations().findOne({ sessionId: BOT }))!,
      [
        {
          id: 'resource-post',
          source: 'agent.resource',
          metadata: sender('agent', `${CHANNEL_SENDER_PREFIX}${CHAT}`) as never,
        },
      ],
      'stop',
      (...args) => {
        started.push(args)

        return Promise.resolve({ run: Promise.resolve() })
      },
    )
    expect(started).toEqual([])
    await store(CHAT, 'c3', 'user', 'ok', sender('user', OWNER))
    expect(await reactInChannelInstead({ ...read!, teamId: TEAM }, post('c3', 'ok'), deps(0))).toBe(
      false,
    )
  })

  test('a post with something unread before it, or not after the bot’s post, wakes the bot', async () => {
    const chat = async () => ({
      ...(await agentConversations().findOne({ sessionId: CHAT }))!,
      teamId: TEAM,
    })
    const post = (id: string, words: string) => ({
      id,
      text: words,
      metadata: sender('user', OWNER) as never,
      signedIn: true,
    })

    await store(CHAT, 'd1', 'user', 'Pronto, publiquei.', sender('agent', BOT))
    await store(CHAT, 'd2', 'user', 'roda o build', sender('user', GUEST))
    await store(CHAT, 'd3', 'user', 'valeu', sender('user', OWNER))
    expect(await reactInChannelInstead(await chat(), post('d3', 'valeu'), deps(0))).toBe(false)

    // The bot's answer stored after the note does not count as the one before it.
    await agentConversations().updateOne(
      { sessionId: CHAT },
      { $set: { [`agentReadIndex.${BOT}`]: index - 1 } },
    )
    await store(CHAT, 'd4', 'user', 'valeu', sender('user', OWNER))
    await store(CHAT, 'd5', 'user', 'Pronto, publiquei.', sender('agent', BOT))
    expect(await reactInChannelInstead(await chat(), post('d4', 'valeu'), deps(0))).toBe(false)
    expect(await reactionsOf(CHAT, 'd4')).toBeUndefined()
  })

  test('in its own conversation, a reply stored after the note is not the one before it', async () => {
    await store(BOT, 'p1', 'user', 'roda o build', sender('user', OWNER))
    const turn = await send('p2', 'valeu', OWNER, false)

    await store(BOT, 'reply-late', 'assistant', 'Pronto, publiquei.')
    expect(await reactInsteadOfTurn(turn, deps(0))).toBe(false)
  })

  test('a reaction that does not land leaves the chat’s places, nor do they move without it', async () => {
    const post = (id: string, words: string) => ({
      id,
      text: words,
      metadata: sender('user', OWNER) as never,
      signedIn: true,
    })
    const places = async () => {
      const chat = await agentConversations().findOne({ sessionId: CHAT })

      return [chat?.agentReadIndex?.[BOT], chat?.agentReminders?.[BOT]?.index]
    }

    await store(CHAT, 'e1', 'user', 'Pronto, publiquei.', sender('agent', BOT))
    const before = index - 1

    await agentConversations().updateOne(
      { sessionId: CHAT },
      {
        $set: {
          [`agentReadIndex.${BOT}`]: before,
          [`agentReminders.${BOT}`]: { index: before, count: 1 },
        },
      },
    )
    await store(CHAT, 'e2', 'user', 'valeu', sender('user', OWNER))
    const chat = { ...(await agentConversations().findOne({ sessionId: CHAT }))!, teamId: TEAM }
    const faces = ['😀', '😁', '😂', '🤣', '😃', '😄', '😅', '😆', '😉', '😊']
    const more = ['😋', '😎', '😍', '😘', '🥰', '😗', '😙', '😚', '🙂', '🤗']
    const full = [...faces, ...more].map((emoji) => ({
      emoji,
      by: { type: 'user' as const, id: OWNER, name: 'x' },
      at: at(0),
    }))

    await agentMessages().updateOne(
      { sessionId: CHAT, messageId: 'e2' },
      { $set: { reactions: full } },
    )
    expect(await reactInChannelInstead(chat, post('e2', 'valeu'), deps(0) as never)).toBe(false)
    expect(await places()).toEqual([before, before])

    const messages = agentMessages().collectionName
    const refuseBot = { $nor: [{ 'reactions.by.id': BOT }] }

    await agentMessages().updateOne(
      { sessionId: CHAT, messageId: 'e2' },
      { $unset: { reactions: '' } },
    )
    await agentMessages().db.command({ collMod: messages, validator: refuseBot })
    try {
      await expect(
        reactInChannelInstead(chat, post('e2', 'valeu'), deps(0) as never),
      ).rejects.toThrow()
    } finally {
      await agentMessages().db.command({ collMod: messages, validator: {} })
    }
    expect(await places()).toEqual([before, before])
    expect(await reactionsOf(CHAT, 'e2')).toBeUndefined()

    expect(await reactInChannelInstead(chat, post('e2', 'valeu'), deps(0) as never)).toBe(true)
    expect(await places()).toEqual([index - 1, index - 1])
  })

  test('the chat’s post path reacts with the server’s own settings', async () => {
    const was = config.mexericaReactions.enabled

    await store(CHAT, 'f1', 'user', 'Pronto, publiquei.', sender('agent', BOT))
    await agentConversations().updateOne(
      { sessionId: CHAT },
      {
        $set: {
          [`agentReadIndex.${BOT}`]: index - 1,
          [`agentReminders.${BOT}`]: { index: index - 1, count: 1 },
        },
      },
    )
    await store(CHAT, 'f2', 'user', 'valeu', sender('user', OWNER))
    const chat = { ...(await agentConversations().findOne({ sessionId: CHAT }))!, teamId: TEAM }
    const args = {
      sessionId: CHAT,
      ownerUserId: OWNER,
      messageId: 'f2',
      emoji: '🙏',
      actor: { type: 'agent' as const, id: BOT, name: 'Berga' },
      action: 'add' as const,
    }

    await teams().insertOne({
      _id: new ObjectId(TEAM),
      name: 'Pomar',
      ownerID: new ObjectId(OWNER),
      createdAt: at(0),
      members: [{ userId: new ObjectId(OWNER), role: 'ADMINISTRATOR' }],
    } as never)
    config.mexericaReactions.enabled = true
    try {
      expect(await landed(index - 1, args)).toBe(false)
      expect(
        await reactedInChannel(chat, {
          id: 'f2',
          text: 'valeu',
          metadata: sender('user', OWNER) as never,
          signedIn: true,
        }),
      ).toBe(true)
    } finally {
      config.mexericaReactions.enabled = was
      await teams().deleteOne({ _id: new ObjectId(TEAM) })
    }
    expect(await reactionsOf(CHAT, 'f2')).toEqual([
      { emoji: '🙏', by: { type: 'agent', id: BOT, name: 'Berga' } },
    ])
    expect(await landed(index - 1, args)).toBe(true)
  })
})
