// Text people and outside chats give that is stored with keys hidden. Runs when TEST_MONGODB_URI is set.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { setMessageFeedback } from '@/lib/agent/db/conversations'
import { closeDb, connectDb } from '@/lib/db'
import { slackChannelMappings } from '@/lib/slack/agent-bot/collections'
import { ensureExternalChat } from '@/lib/slack/external-chats'
import { ensureTelegramExternalChat } from '@/lib/telegram/external-chats'
import { telegramChats } from '@/lib/telegram/store'

const userId = randomUUID()
const teamId = randomUUID()
const TEXT = `token ghp_${'A1b2C3d4E5'.repeat(4).slice(0, 36)} end`
const SHOWN = 'token [REDACTED:github-token] end'
const titleOf = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.title

describe.skipIf(!process.env.TEST_MONGODB_URI)('text stored with keys hidden', () => {
  beforeAll(connectDb)

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId })
    await slackChannelMappings().deleteMany({ teamId })
    await telegramChats().deleteMany({ teamId })
    await closeDb()
  })

  test('the comment left with a rating', async () => {
    const sessionId = randomUUID()

    await agentMessages().insertOne({
      sessionId,
      userId,
      messageId: 'm',
      index: 0,
      role: 'assistant',
      parts: [],
      createdAt: new Date(),
    } as never)
    await setMessageFeedback({
      sessionId,
      ownerUserId: userId,
      messageId: 'm',
      rating: 'down',
      comment: TEXT,
      voterUserId: userId,
    })
    const stored = (await agentMessages().findOne({ sessionId })) as {
      feedback?: { comment?: string }
    } | null

    expect(stored?.feedback?.comment).toBe(SHOWN)
  })

  test('the name of a connected Slack channel', async () => {
    const mapping = { slackWorkspaceId: randomUUID(), slackChannelId: 'C1', teamId }

    await slackChannelMappings().insertOne(mapping as never)
    expect(await titleOf(await ensureExternalChat(mapping, userId, TEXT))).toBe(SHOWN)
  })

  test('the name of a connected Telegram chat', async () => {
    const chat = { _id: randomUUID(), teamId, title: TEXT }

    await telegramChats().insertOne(chat as never)
    expect(await titleOf(await ensureTelegramExternalChat(chat as never, userId))).toBe(SHOWN)
  })
})
