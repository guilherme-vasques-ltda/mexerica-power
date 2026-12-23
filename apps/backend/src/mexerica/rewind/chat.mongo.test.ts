// MEP-1787 against a real MongoDB: rewinding the owner's 1:1 chat with a Bot, whose one memory also
// holds what teammates said in groups. Runs when TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { appendConversationMessages } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { answerNotice } from '@/lib/agent/decision-answer'
import { systemSender } from '@/lib/agent/message-metadata'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { usePendingQueue } from '@/lib/test/doubles/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'
import { REMINDER_SENDER_PREFIX } from '@/mexerica/own-request/woken-by'
import { messageSearchIndex } from '@/mexerica/search/store'
import { REWIND_TEAM_DATA } from '@/mexerica/team-data/rewind-data'

import { chatRewindFields } from './chat'
import { rewindConversation, undoRewind } from './service'
import { rewoundMessages, setupConversationRewindIndexes } from './store'

import type { Rewindable } from './rules'

let queued = false

useRedis({ redisEnabled: () => false })
useAgentRunStore({
  getActiveAgentRunForSession: async () => null,
  reserveActiveAgentRunForSession: async () => async () => {},
})
usePendingQueue({ hasQueuedTranscriptMessage: async () => queued })

const owner = randomUUID()
const mate = randomUUID()
const team = randomUUID()

let bot = ''
let chat = ''
let group = ''
let minute = 0

const clock = () => new Date(Date.UTC(2026, 0, 1, 0, ++minute))
const read = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId })) as unknown as Rewindable
const stored = (sessionId: string) =>
  agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()
const texts = async (sessionId: string) =>
  (await stored(sessionId)).map(({ parts }) => (parts[0] as { text: string }).text)

/** Stores a message as the app does, at its own time. */
async function put(
  sessionId: string,
  text: string,
  {
    role = 'user',
    metadata,
    parts = [],
  }: { role?: string; metadata?: object; parts?: object[] } = {},
) {
  const id = randomUUID()

  await appendConversationMessages({
    sessionId,
    userId: owner,
    teamId: team,
    messages: [{ id, role, parts: [{ type: 'text', text }, ...parts], metadata } as never],
  })
  await agentMessages().updateOne({ messageId: id }, { $set: { createdAt: clock() } })

  return id
}

const person = (id: string) => ({
  version: 1,
  source: 'nuphos',
  sender: { type: 'user', id, displayName: 'P' },
  sentAt: new Date().toISOString(),
})
const asBot = () => ({
  source: 'agent.thread',
  sender: { type: 'agent', id: bot, displayName: 'Nina' },
  sourceSessionId: bot,
  sentAt: new Date().toISOString(),
})
const notice = (where: string, postId?: string) => ({
  source: 'agent.resource',
  sender: { type: 'system', id: `channel:${where}`, displayName: 'chat' },
  resourceUrl: `/teams/${team}/agent/${where}`,
  sentAt: new Date().toISOString(),
  ...(postId
    ? {
        channelPost: {
          id: postId,
          sender: { type: 'user', id: owner, displayName: 'P' },
          text: '',
        },
      }
    : {}),
})

const fromAgent = (id: string, more: object = {}) => ({
  version: 1,
  source: 'agent.thread',
  sender: { type: 'agent', id, displayName: 'Agent' },
  sourceSessionId: id,
  sentAt: new Date().toISOString(),
  ...more,
})

/** A Job `parentSessionId` opened, and what its messages carry. */
async function job(parentSessionId: string, more: object = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    parentSessionId,
    userId: owner,
    teamId: team,
    title: 'Job',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
  })

  return fromAgent(sessionId, more)
}

const asking = (id: string) => ({
  type: 'tool-request_user_decision',
  toolCallId: `call-${id}`,
  state: 'output-available',
  input: {},
  output: { requestId: id },
})
/** What the Bot is given once its question is answered. */
const told = (id: string) =>
  answerNotice(
    { id, question: 'Which color?' } as never,
    { text: 'blue' },
    { displayName: 'P', owner: true },
  )

/** The owner answers the Bot's question on its card: the Bot is given it, and the chat keeps it. */
async function answer(id: string) {
  await put(bot, told(id), { metadata: systemSender('nuphos:decision', 'Nuphos') })
  await put(chat, 'blue', { metadata: { ...person(owner), requestId: id } })
}

/** Someone writes in a chat, the Bot's turn opens, it posts there and ends. Returns its post. */
async function turn(where: string, text: string, who = owner, extra: object[] = []) {
  const asked = await put(where, `${text}?`, { metadata: person(who) })

  await put(bot, `${text}: ${where}`, { metadata: notice(where, asked) })
  const reply = await put(where, `${text}!`, { metadata: asBot() })
  const { index } = (await agentMessages().findOne({ messageId: reply }))!

  await agentConversations().updateOne(
    { sessionId: where },
    { $set: { [`agentReadIndex.${bot}`]: index - 1 } },
  )
  await put(bot, `did ${text}`, {
    role: 'assistant',
    parts: [{ type: 'text', text: `channel_post ${where}` }, ...extra],
  })

  return reply
}

const rewindTo = async (messageId: string) => rewindConversation(await read(chat), messageId)
const undo = async (id = '') => undoRewind(await read(chat), id)

describe.skipIf(!process.env.TEST_MONGODB_URI)('rewinding a 1:1 chat with a Bot', () => {
  beforeAll(async () => {
    await connectDb()
    await setupConversationRewindIndexes()
    await agentMessages().createIndex({ userId: 1, sessionId: 1, index: 1 }, { unique: true })
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: owner })
    await messageSearchIndex().deleteMany({ teamId: team })
    for (const entry of REWIND_TEAM_DATA) await entry.eraseTeam?.(team)
    await closeDb()
  })
  beforeEach(async () => {
    queued = false
    await agentConversations().deleteMany({ teamId: team })
    ;[bot, chat, group] = [randomUUID(), randomUUID(), randomUUID()]
    const base = {
      userId: owner,
      teamId: team,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      generalAccess: 'none',
    }

    await agentConversations().insertMany([
      { ...base, sessionId: bot, title: 'Nina', agentRuntime: 'claude-code', avatar: 'a1' },
      { ...base, sessionId: chat, title: '', kind: 'channel', agentSessionIds: [bot] },
      {
        ...base,
        sessionId: group,
        title: 'Launch',
        kind: 'channel',
        group: true,
        participantIds: [mate],
        agentSessionIds: [bot],
      },
    ] as never)
  })

  test('takes the chat’s later turns out of the Bot’s memory and leaves the group’s', async () => {
    const one = await turn(chat, 'one')

    await turn(chat, 'two')
    await turn(group, 'theirs', mate)
    await turn(chat, 'three')
    const [mark] = await rewindTo(one)

    expect(mark).toMatchObject({ messageId: one, hidden: 4 })
    expect(await texts(chat)).toEqual(['one?', 'one!'])
    expect(await texts(group)).toEqual(['theirs?', 'theirs!'])
    expect(await texts(bot)).toEqual([`one: ${chat}`, 'did one', `theirs: ${group}`, 'did theirs'])
    expect(await read(chat)).toMatchObject({ messageCount: 2, agentReadIndex: { [bot]: 1 } })
    expect(await read(bot)).toMatchObject({ messageCount: 4 })
    expect(await rewoundMessages().countDocuments({ sessionId: group })).toBe(0)
  })

  test('undo returns both conversations exactly as they were', async () => {
    const one = await turn(chat, 'one')

    await turn(group, 'theirs', mate)
    await turn(chat, 'two')
    const before = [await stored(chat), await stored(bot)]
    const place = (await read(chat)).agentReadIndex
    const [mark] = await rewindTo(one)

    expect(await undo(mark?.id)).toEqual([])
    expect([await stored(chat), await stored(bot)]).toEqual(before)
    expect((await read(chat)).agentReadIndex).toEqual(place)
    expect(await rewoundMessages().countDocuments({ rewindId: mark?.id })).toBe(0)
  })

  test('what a group said since keeps its place when the turns return', async () => {
    const one = await turn(chat, 'one')

    await turn(chat, 'two')
    const [mark] = await rewindTo(one)

    await turn(group, 'later', mate)
    await turn(chat, 'instead')
    const [swapped] = await undo(mark?.id)

    expect(await texts(chat)).toEqual(['one?', 'one!', 'two?', 'two!'])
    expect(await texts(bot)).toEqual([
      `one: ${chat}`,
      'did one',
      `two: ${chat}`,
      'did two',
      `later: ${group}`,
      'did later',
    ])
    await undo(swapped?.id)
    expect(await texts(chat)).toEqual(['one?', 'one!', 'instead?', 'instead!'])
    expect(await texts(bot)).toEqual([
      `one: ${chat}`,
      'did one',
      `later: ${group}`,
      'did later',
      `instead: ${chat}`,
      'did instead',
    ])
  })

  test('the Bot’s summary leaves only when it covers what left, and returns with it', async () => {
    const one = await turn(chat, 'one')

    await turn(chat, 'two')
    const [early] = await rewindTo(one)

    await undo(early?.id)
    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { compactionSummary: 'covers two', compactionMessageCount: 4 } },
    )
    const [mark] = await rewindTo(one)

    expect(await read(bot)).not.toHaveProperty('compactionSummary')
    await undo(mark?.id)
    expect(await read(bot)).toMatchObject({ compactionSummary: 'covers two' })
    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { compactionSummary: 'covers one', compactionMessageCount: 2 } },
    )
    await rewindTo(one)
    expect(await read(bot)).toMatchObject({ compactionSummary: 'covers one' })
  })

  test('what the owner said in the Bot’s own conversation leaves with the turn', async () => {
    const one = await turn(chat, 'one')

    await put(bot, 'tell me there', { metadata: person(owner) })
    await put(chat, 'here it is', { metadata: asBot() })
    await put(bot, `told ${chat}`, { role: 'assistant' })
    expect(await rewindTo(one)).toHaveLength(1)
    expect(await texts(bot)).toEqual([`one: ${chat}`, 'did one'])
  })

  test('the owner’s answer the Bot kept silent on, and its reminder, leave and return', async () => {
    const one = await turn(chat, 'one')

    await put(bot, 'on its own', { metadata: notice(randomUUID()) })
    await put(bot, 'asked', { role: 'assistant', parts: [asking('q1')] })
    await answer('q1')
    await put(bot, 'noted', { role: 'assistant' })
    await put(bot, 'say it there', {
      metadata: systemSender(`${REMINDER_SENDER_PREFIX}${chat}`, 'Nuphos'),
    })
    await put(bot, 'nothing to say', { role: 'assistant' })
    const before = [await stored(chat), await stored(bot)]
    const [mark] = await rewindTo(one)

    expect(await texts(chat)).toEqual(['one?', 'one!'])
    // The turn that asked was not of this chat: only the answer's leaves.
    expect(await texts(bot)).toEqual([`one: ${chat}`, 'did one', 'on its own', 'asked'])
    await undo(mark?.id)
    expect([await stored(chat), await stored(bot)]).toEqual(before)
  })

  test('a Job the Bot opened reports back, and its turn leaves with the chat', async () => {
    const one = await turn(chat, 'one')

    await put(bot, 'job done', { metadata: await job(bot) })
    await put(chat, 'it is done', { metadata: asBot() })
    await put(bot, `told ${chat}`, { role: 'assistant' })
    await rewindTo(one)
    expect(await texts(bot)).toEqual([`one: ${chat}`, 'did one'])
  })

  test('undo brings the messages back past a turn that cannot leave the memory', async () => {
    const one = await turn(chat, 'one')

    await turn(chat, 'two')
    const [mark] = await rewindTo(one)

    await turn(chat, 'three')
    await answer('q1')
    await put(bot, `told ${group}`, { role: 'assistant' })
    await turn(chat, 'four')
    const after = [await stored(chat), await stored(bot)]
    const mixedTurn = [told('q1'), `told ${group}`]
    const [swapped] = await undo(mark?.id)

    expect(await texts(chat)).toEqual(['one?', 'one!', 'two?', 'two!'])
    expect(await texts(bot)).toEqual([
      `one: ${chat}`,
      'did one',
      `two: ${chat}`,
      'did two',
      ...mixedTurn,
    ])
    await undo(swapped?.id)
    expect([await stored(chat), await stored(bot)]).toEqual(after)
  })

  describe('refuses, and changes nothing', () => {
    const refused = async (messageId: string, code: string) => {
      const before = [await stored(chat), await stored(bot), await stored(group)]

      await expect(rewindTo(messageId)).rejects.toMatchObject({ code })
      expect([await stored(chat), await stored(bot), await stored(group)]).toEqual(before)
    }

    test('a later turn opened by this chat and a group together', async () => {
      const one = await turn(chat, 'one')

      await put(bot, 'both', { metadata: notice(group) })
      await turn(chat, 'two')
      await refused(one, 'rewind_mixed')
    })

    test('a later turn shared with a group the Bot has left since', async () => {
      const one = await turn(chat, 'one')

      await put(bot, 'both', { metadata: notice(group) })
      await turn(chat, 'two')
      await agentConversations().updateOne({ sessionId: group }, { $set: { agentSessionIds: [] } })
      await refused(one, 'rewind_mixed')
    })

    test('a later turn that read or wrote in a group', async () => {
      const one = await turn(chat, 'one')

      await turn(chat, 'two', owner, [{ type: 'tool', input: { channelId: group } }])
      await refused(one, 'rewind_mixed')
    })

    test('a later turn a teammate opened in the Bot’s own conversation', async () => {
      const one = await turn(chat, 'one')

      await put(bot, 'tell her', { metadata: person(mate) })
      await put(chat, 'Ana asked for it', { metadata: asBot() })
      await put(bot, `told ${chat}`, { role: 'assistant' })
      await refused(one, 'rewind_mixed')
    })

    test('a later turn a teammate joined in the Bot’s own conversation', async () => {
      const one = await turn(chat, 'one')

      await put(bot, 'tell me there', { metadata: person(owner) })
      await put(chat, 'here it is', { metadata: asBot() })
      await put(bot, `told ${chat}`, {
        role: 'assistant',
        parts: [{ type: 'data-steering', data: { id: 's2', metadata: person(mate) } }],
      })
      await refused(one, 'rewind_mixed')
    })

    describe.each([
      ['an automation', () => systemSender(`trigger:${'a'.repeat(24)}`, 'Daily')],
      ['scheduled work', () => systemSender(`scheduled-work:${'a'.repeat(24)}`, 'Scheduled work')],
      ['GitHub', () => systemSender('github', 'GitHub')],
      ['another Bot', () => fromAgent(randomUUID())],
      ['a Job others asked for', () => job(bot, { askedByOthers: true })],
      ['another Bot’s Job', () => job(randomUUID())],
    ] as [string, () => object | Promise<object>][])('a later turn of %s', (_, sender) => {
      test('that posted in the chat', async () => {
        const one = await turn(chat, 'one')

        await put(bot, 'work', { metadata: await sender() })
        await put(chat, 'news', { metadata: asBot() })
        await put(bot, `told ${chat}`, { role: 'assistant' })
        await refused(one, 'rewind_mixed')
      })

      test('that also took the owner’s answer', async () => {
        const one = await turn(chat, 'one')

        await put(bot, 'work', { metadata: await sender() })
        await answer('q1')
        await put(bot, 'noted', { role: 'assistant' })
        await refused(one, 'rewind_mixed')
      })

      test('that joined the one the owner’s answer opened', async () => {
        const one = await turn(chat, 'one')

        await answer('q1')
        await put(bot, 'noted', {
          role: 'assistant',
          parts: [{ type: 'data-steering', data: { id: 's3', metadata: await sender() } }],
        })
        await refused(one, 'rewind_mixed')
      })
    })

    test('an answer whose turn also worked in a group', async () => {
      const one = await turn(chat, 'one')

      await answer('q1')
      await put(bot, `told ${group}`, { role: 'assistant' })
      await refused(one, 'rewind_mixed')
    })

    test('a reply whose turn also took an answer given after it', async () => {
      await put(bot, `one: ${chat}`, { metadata: notice(chat) })
      const one = await put(chat, 'one!', { metadata: asBot() })

      await put(chat, 'blue', { metadata: { ...person(owner), requestId: 'q1' } })
      await put(bot, 'did both', {
        role: 'assistant',
        parts: [{ type: 'data-steering', data: { id: 's1', text: told('q1') } }],
      })
      await refused(one, 'rewind_inside_reply')
    })

    test('a reply the Bot went on from', async () => {
      const one = await turn(chat, 'one')

      await put(chat, 'and one more thing', { metadata: asBot() })
      await refused(one, 'rewind_inside_reply')
    })

    test('a reply whose turn also took a message sent after it', async () => {
      const asked = await put(chat, 'one?', { metadata: person(owner) })

      await put(bot, `one: ${chat}`, { metadata: notice(chat, asked) })
      const reply = await put(chat, 'one!', { metadata: asBot() })
      const more = await put(chat, 'and this', { metadata: person(owner) })

      await put(bot, 'did both', {
        role: 'assistant',
        parts: [{ type: 'data-steering', data: { id: 's1', metadata: notice(chat, more) } }],
      })
      await refused(reply, 'rewind_inside_reply')
    })

    test('a message of someone else in the chat', async () => {
      const one = await turn(chat, 'one')

      await put(chat, 'hello', { metadata: person(mate) })
      await refused(one, 'rewind_mixed')
    })

    test('the owner’s own message, and a queue that still waits', async () => {
      const one = await turn(chat, 'one')

      await turn(chat, 'two')
      await refused((await stored(chat))[0]!.messageId, 'message_not_rewindable')
      queued = true
      await refused(one, 'conversation_busy')
    })
  })

  describe('only the owner’s own 1:1 is offered it', () => {
    const offered = async (sessionId: string, viewer = owner) =>
      chatRewindFields(await read(sessionId), viewer)

    test('and a group never, nor a chat that ever was one', async () => {
      expect(await offered(chat)).toEqual({ canRewind: true })
      expect(await offered(chat, mate)).toEqual({})
      expect(await offered(group)).toEqual({})
      const reply = await turn(group, 'theirs', mate)

      await expect(rewindConversation(await read(group), reply)).rejects.toMatchObject({
        code: 'rewind_unsupported',
      })
      await agentConversations().updateOne(
        { sessionId: chat },
        { $set: { [`memberReadSeq.${mate}`]: 1 } },
      )
      expect(await offered(chat)).toEqual({})
    })

    test('and not with Berga or a Bot another app writes to', async () => {
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { metadata: { source: 'slack.agent' } } },
      )
      expect(await offered(chat)).toEqual({})
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { metadata: { source: 'agent.berga' } } },
      )
      expect(await offered(chat)).toEqual({})
    })
  })
})
