// Who a chat's notice speaks for, against a real MongoDB. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { channelNoticeSender, withChannelPosts } from '@/lib/agent/channel-wake'
import { channelNotice } from '@/lib/agent/db/channel-notes'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-system-sender'
import { closeDb, connectDb } from '@/lib/db'

import { withAskedBy } from './mark'
import { ownRequestOf } from './own-request'

const run = new ObjectId().toHexString()
const channelId = `chan-${run}`
const bot = `bot-${run}`
const owner = `owner-${run}`
let count = 0

const person = (id: string) => ({
  version: 1,
  sender: { type: 'user', id, displayName: id },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
})

async function post(metadata: unknown) {
  await agentMessages().insertOne({
    sessionId: channelId,
    userId: owner,
    index: count,
    messageId: `m${String(count)}`,
    role: 'user',
    parts: [{ type: 'text', text: `post ${String(count)}` }],
    metadata,
  } as never)
  count++
  await agentConversations().updateOne({ sessionId: channelId }, { $set: { messageCount: count } })
}

/** The owner whose request the Bot's next turn is, as the turn itself decides it. */
async function askedBy(before?: string) {
  const channel = (await agentConversations().findOne({ sessionId: channelId }))!
  const { messages, markRead } = await withChannelPosts(bot, owner, [
    {
      source: 'agent.resource',
      metadata: withAskedBy(channelNoticeSender('team', channel, 'chan'), before),
      renderedText: channelNotice(channel),
    },
  ])

  await markRead()

  return ownRequestOf({ userId: owner, endpoint: { local: {} } }, messages)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('whose request a chat notice is', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertMany(
      [channelId, bot].map((sessionId) => ({
        sessionId,
        userId: owner,
        teamId: 'team',
        title: sessionId,
        firstMessage: '',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
        ...(sessionId === channelId
          ? { kind: 'channel', agentSessionIds: [bot], agentReadIndex: { [bot]: -1 } }
          : {}),
      })) as never,
    )
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: channelId })
    await agentConversations().deleteMany({ sessionId: { $in: [channelId, bot] } })
    await closeDb()
  })

  test('the owner posting is asking', async () => {
    await post(person(owner))
    expect(await askedBy()).toBe(owner)
  })

  test('a teammate posting is not the owner asking, even right after them', async () => {
    await post(person('mate'))
    expect(await askedBy()).toBeUndefined()
    await post(person(owner))
    await post(person('mate'))
    expect(await askedBy()).toBeUndefined()
  })

  test('a notice queued again follows the newest post, not its earlier author', async () => {
    await post(person('mate'))
    expect(await askedBy(owner)).toBeUndefined()
  })

  test("an automation's post speaks for whoever made it", async () => {
    await post(withAskedBy(systemSender('nuphos:trigger:1', 'Daily'), owner))
    expect(await askedBy()).toBe(owner)
    await post(withAskedBy(systemSender('nuphos:trigger:2', 'Daily'), 'mate'))
    expect(await askedBy()).toBeUndefined()
    await post(systemSender('nuphos:other', 'Notice'))
    expect(await askedBy()).toBeUndefined()
  })
})
