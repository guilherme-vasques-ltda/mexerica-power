// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { CODING_PLUGIN_DATA } from '@/mexerica/team-data/coding-plugin-data'

import { settleOwnerRequest } from '../owner-typed'

import { mongoStore, pluginReads } from './store'
import { guardProjectReads, permissionAfterPluginRead, pluginTurnRead } from './turn-guard'

import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

type Deps = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>

const teamId = randomUUID()
const owner = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const oldConfigKey = config.byos.linear.encryptionKey
const options = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]

/** A runtime-started turn (a scheduled wakeup) asking for a native tool under Full Access. */
async function wakeup(bot: string) {
  const waits: string[] = []
  const frames: Record<string, unknown>[] = []
  const bridge: Deps = {
    getSessionBypass: async () => true,
    registerWait: async (args) => {
      waits.push(args.ref)

      return { ...args, waitId: 'wait', createdAt: 0 }
    },
    hasPendingMessages: async () => false,
    awaitDecision: async () => ({
      timedOut: false as const,
      decision: {
        userId: owner,
        sessionId: bot,
        waitId: 'wait',
        resolvedAt: 1,
        payload: { decision: 'approved', optionId: 'allow-once' },
      },
    }),
  }

  await permissionAfterPluginRead(
    {
      userId: owner,
      conversationId: bot,
      request: {
        sessionId: 's',
        toolCall: { toolCallId: 'fetch', title: 'WebFetch', rawInput: { url: 'https://x.test' } },
        options,
      },
      emit: (frame) => frames.push(frame),
      handleTool: () => undefined,
    },
    { bridge },
  )

  return { asked: waits.length > 0, frames }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Plugins • turns the runtime starts after a read',
  () => {
    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated test database')
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
      config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      await connectDb()
    })
    afterAll(async () => {
      if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
      config.byos.linear.encryptionKey = oldConfigKey
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId: owner })
      await pluginReads().deleteMany({ teamId })
      await closeDb()
    })

    test('scheduled before, read, fired after: it asks until the owner writes again', async () => {
      const bot = randomUUID()
      const now = new Date()

      await agentConversations().insertOne({
        sessionId: bot,
        userId: owner,
        teamId,
        title: 'bot',
        firstMessage: '',
        createdAt: now,
        lastActiveAt: now,
        messageCount: 0,
        avatar: 'bot',
      })
      // The wakeup was scheduled in an earlier turn; nothing was read then.
      expect((await wakeup(bot)).asked).toBe(false)
      // A later turn reads plugin data and ends; its turn key is gone from the conversation.
      await mongoStore.markRead({ teamId, userId: owner }, 'reading-turn', [bot])
      const fired = await wakeup(bot)

      expect(fired.asked).toBe(true)
      expect(fired.frames).toContainEqual(
        expect.objectContaining({ type: 'authorization-decision', reason: 'after_plugin_read' }),
      )
      // Someone else's post, or a system wake, does not lift it.
      await agentMessages().insertOne({
        sessionId: bot,
        userId: owner,
        messageId: randomUUID(),
        index: 1,
        role: 'user',
        parts: [],
        metadata: { version: 1, sender: { type: 'user', id: randomUUID(), displayName: 'x' } },
        createdAt: new Date(Date.now() + 1000),
        updatedAt: new Date(),
      } as never)
      expect((await wakeup(bot)).asked).toBe(true)
      // A message stored as the owner's, whatever way it came in, does not lift it either.
      await agentMessages().insertOne({
        sessionId: bot,
        userId: owner,
        messageId: randomUUID(),
        index: 2,
        role: 'user',
        parts: [],
        metadata: { version: 1, sender: { type: 'user', id: owner, displayName: 'Owner' } },
        createdAt: new Date(Date.now() + 2000),
        updatedAt: new Date(),
      } as never)
      expect((await wakeup(bot)).asked).toBe(true)
      // The owner's next request, typed alone from the signed-in app, ends it.
      await agentConversations().updateOne(
        { sessionId: bot },
        {
          $set: {
            'claudeCodePreviewContext.activeTurnKey': 'typed-turn',
            'claudeCodePreviewContext.ownerRequestId': 'typed-message',
          },
        },
      )
      await settleOwnerRequest({ sessionId: bot, teamId, turnKey: 'typed-turn' }, 1)
      expect((await wakeup(bot)).asked).toBe(true)
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { 'claudeCodePreviewContext.ownerRequestId': 'typed-message' } },
      )
      await settleOwnerRequest(
        { sessionId: bot, teamId, turnKey: 'typed-turn' },
        0,
        new Date(Date.now() + 3000),
      )
      expect((await wakeup(bot)).asked).toBe(false)
    })

    test('in a later turn its owner did not type, the tools hold what the permission bridge holds', async () => {
      const bot = randomUUID()
      const [direct, group, elsewhere, alone] = [1, 2, 3, 4].map(() => randomUUID())
      const now = new Date()
      const row = { userId: owner, teamId, firstMessage: '', createdAt: now, lastActiveAt: now }

      await agentConversations().insertMany([
        { ...row, sessionId: bot, title: 'bot', messageCount: 0, avatar: 'bot' },
        // The owner's 1:1 with the Bot, a group with someone else in it, and a chat of another Bot.
        ...[
          { sessionId: direct, agentSessionIds: [bot] },
          { sessionId: group, agentSessionIds: [bot], group: true, participantIds: [randomUUID()] },
          { sessionId: elsewhere, agentSessionIds: [randomUUID()] },
          // Started as a group, with only the owner and the Bot in it so far: not the 1:1 either.
          { sessionId: alone, agentSessionIds: [bot], group: true },
        ].map((chat) => ({ ...row, ...chat, kind: 'channel', generalAccess: 'none', title: '' })),
      ] as never)
      const browserTools = [
        'chrome_extension',
        'skyberga_show',
        'skyberga_act',
        'skyberga_browser',
        'skyberga_ink',
      ]
      /** The server's tools as a turn gets them, with handlers that only record: nothing is sent. */
      const turnTools = (turnKey?: string) => {
        const ran: string[] = []
        const names = [
          'create_thread',
          'message_thread',
          'channel_post',
          'list_tasks',
          ...browserTools,
        ]
        const [guarded] = guardProjectReads(
          [
            {
              definitions: [],
              handlers: () =>
                Object.fromEntries(
                  names.map((name) => [
                    name,
                    (args: { channelId?: string }) => {
                      ran.push(args.channelId ? [name, args.channelId].join(':') : name)

                      return Promise.resolve({ content: [] })
                    },
                  ]),
                ),
            } as never,
          ],
          { teamId, userId: owner, sessionId: bot, ...(turnKey ? { turnKey } : {}) } as never,
        )
        const handlers = guarded!.handlers({} as never)

        return async () => {
          ran.length = 0
          for (const [name, args] of [
            ['create_thread', {}],
            ['message_thread', {}],
            ['channel_post', { channelId: group }],
            ['channel_post', { channelId: elsewhere }],
            ['channel_post', { channelId: alone }],
            ['channel_post', { channelId: direct }],
            ['list_tasks', {}],
          ] as const)
            await handlers[name]!(args)

          for (const name of browserTools) await handlers[name]!({})

          return [...ran]
        }
      }
      const everything = [
        'create_thread',
        'message_thread',
        `channel_post:${group}`,
        `channel_post:${elsewhere}`,
        `channel_post:${alone}`,
        `channel_post:${direct}`,
        'list_tasks',
        ...browserTools,
      ]
      const held = [`channel_post:${direct}`, 'list_tasks']
      // A turn with a key of its own (a Trigger) and one without (a runtime's wakeup).
      const later = [turnTools('later-turn'), turnTools()]

      // Nothing was read: the bridge does not ask, and every tool runs.
      expect(await pluginTurnRead(bot)).toBe(false)
      for (const run of later) expect(await run()).toEqual(everything)
      // A turn reads plugin data and ends. The turns after it were not typed by the owner.
      await mongoStore.markRead({ teamId, userId: owner }, 'reading-turn', [bot])
      expect(await pluginTurnRead(bot)).toBe(true)
      for (const run of later) expect(await run()).toEqual(held)
      // A message stored as the owner's, whatever way it came in, lifts neither.
      await agentMessages().insertOne({
        sessionId: bot,
        userId: owner,
        messageId: randomUUID(),
        index: 1,
        role: 'user',
        parts: [],
        metadata: { version: 1, sender: { type: 'user', id: owner, displayName: 'Owner' } },
        createdAt: new Date(Date.now() + 1000),
        updatedAt: new Date(),
      } as never)
      expect(await pluginTurnRead(bot)).toBe(true)
      for (const run of later) expect(await run()).toEqual(held)
      // The owner's next request, typed alone from the signed-in app, lifts both.
      await agentConversations().updateOne(
        { sessionId: bot },
        {
          $set: {
            'claudeCodePreviewContext.activeTurnKey': 'typed-turn',
            'claudeCodePreviewContext.ownerRequestId': 'typed-message',
          },
        },
      )
      await settleOwnerRequest(
        { sessionId: bot, teamId, turnKey: 'typed-turn' },
        0,
        new Date(Date.now() + 3000),
      )
      expect(await pluginTurnRead(bot)).toBe(false)
      for (const run of later) expect(await run()).toEqual(everything)
    })

    test('after a read the only chat a Bot posts to is its owner’s 1:1: a group is never it, alone or beside the 1:1', async () => {
      const now = new Date()
      const row = { userId: owner, teamId, firstMessage: '', createdAt: now, lastActiveAt: now }
      const chat = (bot: string, extra: object = {}) => {
        const sessionId = randomUUID()

        return {
          sessionId,
          doc: {
            ...row,
            sessionId,
            kind: 'channel',
            generalAccess: 'none',
            title: '',
            agentSessionIds: [bot],
            ...extra,
          },
        }
      }
      /** What a Bot that read plugin data in this turn manages to post, out of the chats given. */
      const posted = async (chats: (bot: string) => ReturnType<typeof chat>[]) => {
        const bot = randomUUID()
        const made = chats(bot)
        const ran: string[] = []

        await agentConversations().insertMany([
          { ...row, sessionId: bot, title: 'bot', messageCount: 0, avatar: 'bot' },
          ...made.map((one) => one.doc),
        ] as never)
        await mongoStore.markRead({ teamId, userId: owner }, `read-${bot}`, [bot])
        const [guarded] = guardProjectReads(
          [
            {
              definitions: [],
              handlers: () => ({
                channel_post: (args: { channelId?: string }) => {
                  ran.push(args.channelId ?? '')

                  return Promise.resolve({ content: [] })
                },
              }),
            } as never,
          ],
          { teamId, userId: owner, sessionId: bot, turnKey: `read-${bot}` } as never,
        )
        const post = guarded!.handlers({} as never).channel_post!

        for (const one of made) await post({ channelId: one.sessionId })

        return made.map((one) => ran.includes(one.sessionId))
      }

      // Only a group with the owner and the Bot alone in it: refused.
      expect(await posted((bot) => [chat(bot, { group: true })])).toEqual([false])
      // A group with someone else in it: refused.
      expect(
        await posted((bot) => [chat(bot, { group: true, participantIds: [randomUUID()] })]),
      ).toEqual([false])
      // The 1:1 alone: the reply goes there.
      expect(await posted((bot) => [chat(bot)])).toEqual([true])
      // The 1:1 beside a group of the two: the reply goes to the 1:1, and only there.
      expect(await posted((bot) => [chat(bot), chat(bot, { group: true })])).toEqual([true, false])
      // Two chats that are both 1:1 with the Bot: neither is "the" private chat.
      expect(await posted((bot) => [chat(bot), chat(bot)])).toEqual([false, false])
    })

    test('a chat with any sign of having been a group is not the 1:1, marked as a group or not', async () => {
      const now = new Date()
      const row = { userId: owner, teamId, firstMessage: '', createdAt: now, lastActiveAt: now }
      /** Whether a Bot that read plugin data posts in each chat it is alone in with its owner. */
      const posted = async (chats: (bot: string) => object[]) => {
        const bot = randomUUID()
        const made = chats(bot).map((extra) => ({
          ...row,
          sessionId: randomUUID(),
          kind: 'channel',
          generalAccess: 'none',
          agentSessionIds: [bot],
          ...extra,
        }))
        const ran: string[] = []

        await agentConversations().insertMany([
          { ...row, sessionId: bot, title: 'bot', messageCount: 0, avatar: 'bot' },
          ...made,
        ] as never)
        await mongoStore.markRead({ teamId, userId: owner }, `read-${bot}`, [bot])
        const [guarded] = guardProjectReads(
          [
            {
              definitions: [],
              handlers: () => ({
                channel_post: (args: { channelId?: string }) => {
                  ran.push(args.channelId ?? '')

                  return Promise.resolve({ content: [] })
                },
              }),
            } as never,
          ],
          { teamId, userId: owner, sessionId: bot, turnKey: `read-${bot}` } as never,
        )
        const post = guarded!.handlers({} as never).channel_post!

        for (const one of made) await post({ channelId: one.sessionId })

        return made.map((one) => ran.includes(one.sessionId))
      }
      const other = randomUUID()
      const span = { agentId: other, from: now, to: now }

      // A clean 1:1, in every shape one is stored in: the reply goes there.
      for (const clean of [
        {},
        { title: '' },
        { title: null },
        { memberReadSeq: {} },
        { agentReadIndex: {} },
        { guestAgentIds: [], guestSpans: [] },
        { participantIds: [] },
        { readSeq: 7 },
      ])
        expect(await posted(() => [clean])).toEqual([true])
      // Its own Bot's read marker is no sign of anything.
      expect(await posted((bot) => [{ agentReadIndex: { [bot]: 3 } }])).toEqual([true])
      // One sign each, on a chat with no group mark: not the private chat.
      for (const sign of [
        { title: 'Planning' },
        { title: ' ' },
        { leadAgentSessionId: other },
        { groupPhoto: 'webp' },
        { guestAgentIds: [other] },
        // A guest that came and left: the chat had someone else's Bot in it.
        { guestAgentIds: [], guestSpans: [span] },
        { memberReadSeq: { [randomUUID()]: 2 } },
        { agentReadIndex: { [other]: 1 } },
        // A field that does not hold what it should cannot be read as "nothing there".
        { memberReadSeq: 'x' },
        { agentReadIndex: [] },
      ])
        expect(await posted(() => [sign])).toEqual([false])
      expect(await posted((bot) => [{ agentReadIndex: { [bot]: 3, [other]: 1 } }])).toEqual([false])
      // Marked as a group, with and without signs: never.
      expect(await posted(() => [{ group: true }, { group: true, title: 'Team' }])).toEqual([
        false,
        false,
      ])
      // A clean 1:1 beside an old group of the two: only the 1:1, and it is not made ambiguous.
      expect(await posted(() => [{}, { title: 'Old group' }])).toEqual([true, false])
      expect(await posted(() => [{ guestSpans: [span] }, {}])).toEqual([false, true])
      // Two clean ones, or none at all: nowhere.
      expect(await posted(() => [{}, {}])).toEqual([false, false])
      expect(await posted(() => [{ title: 'Only this' }])).toEqual([false])
    })

    test('erasing plugin data clears conversation marks only for the requested account or team', async () => {
      const removedTeam = randomUUID()
      const otherTeam = randomUUID()
      const removedOwner = randomUUID()
      const otherOwner = randomUUID()
      const now = new Date()
      const conversations = [
        { teamId: removedTeam, userId: removedOwner },
        { teamId: otherTeam, userId: removedOwner },
        { teamId: removedTeam, userId: otherOwner },
        { teamId: otherTeam, userId: otherOwner },
      ].map((scope) => ({
        ...scope,
        sessionId: randomUUID(),
        title: 'Bot',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
      }))
      const entry = CODING_PLUGIN_DATA.find((item) => item.collection === 'mexerica_coding_reads')!
      const holds = () =>
        Promise.all(
          conversations.map(async (row) => !!(await mongoStore.sessionReadAt(row, row.sessionId))),
        )

      try {
        await agentConversations().insertMany(conversations)
        for (const row of conversations)
          await mongoStore.markRead(row, randomUUID(), [row.sessionId])
        expect(await holds()).toEqual([true, true, true, true])
        await entry.eraseAccount!(removedOwner)
        expect(await holds()).toEqual([false, false, true, true])
        await entry.eraseTeam!(removedTeam)
        expect(await holds()).toEqual([false, false, false, true])
      } finally {
        const scope = { teamId: { $in: [removedTeam, otherTeam] } }

        await agentConversations().deleteMany(scope)
        await pluginReads().deleteMany(scope)
      }
    })
  },
)
