// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { settleOwnerRequest } from '../owner-typed'

import { mongoStore, pluginReads } from './store'
import { permissionAfterPluginRead } from './turn-guard'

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
  },
)
