// The channel wake against a real MongoDB: a post with files at the head of a Bot's
// unread page must not freeze its cursor (#6460). Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { installPackage } from '@/mexerica/bot-packages/install'
import { botPackages, mongoPackageStore } from '@/mexerica/bot-packages/store'
import { packageArchive } from '@/mexerica/bot-packages/test-support'

import { channelNoticeSender, withChannelPosts } from './channel-wake'
import { inlinePost } from './channel-wake-page'
import { channelNotice } from './db/channel-notes'
import { readChannelMessages } from './db/channels'
import { agentConversations, agentMessages } from './db/shared'

const run = new ObjectId().toHexString()
const channelId = `chan-${run}`
const bot = `bot-${run}`
const owner = `owner-${run}`
const sender = { type: 'user', id: 'person', displayName: 'Person' }
const upload = { type: 'transfer-upload', groupId: 'screenshot', status: 'ready', files: [] }

let count = 0

async function post(text: string, withFile = false, from = sender) {
  await agentMessages().insertOne({
    sessionId: channelId,
    userId: owner,
    index: count,
    messageId: `m${String(count)}`,
    role: 'user',
    parts: [{ type: 'text', text }, ...(withFile ? [upload] : [])],
    metadata: { version: 1, sender: from, source: 'nuphos', sentAt: new Date().toISOString() },
  } as never)
  count++
  await agentConversations().updateOne({ sessionId: channelId }, { $set: { messageCount: count } })
}

// One wake: the notice is built, its posts are shown, and the turn is handed over.
async function wake() {
  const channel = (await agentConversations().findOne({ sessionId: channelId }))!
  const notice = {
    source: 'agent.resource',
    metadata: channelNoticeSender('team', channel, 'chan'),
    renderedText: channelNotice(channel),
  }
  const { messages, markRead } = await withChannelPosts(bot, owner, [notice])

  await markRead()

  return messages[0]?.renderedText ?? ''
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a channel wake with a file at the head of the page',
  () => {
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

    test('two notices of one chat in the same turn show its posts once', async () => {
      await post('Just once')
      const channel = (await agentConversations().findOne({ sessionId: channelId }))!
      const notice = (id: string) => ({
        id,
        source: 'agent.resource',
        metadata: channelNoticeSender('team', channel, 'chan'),
        renderedText: channelNotice(channel),
      })
      const { messages, markRead } = await withChannelPosts(bot, owner, [
        notice('requeued'),
        notice('newer'),
      ])

      expect(messages.map(({ id }) => id)).toEqual(['requeued'])
      expect(messages[0]!.renderedText).toContain('Just once')
      await markRead()
      expect(await wake()).toBe('')
    })

    test('a package command its owner posts carries what it asks for; another person’s does not', async () => {
      const at = { botId: bot, teamId: 'team', ownerId: owner }

      await installPackage(at, packageArchive(), {
        store: mongoPackageStore,
        now: () => new Date(),
      })
      await post('/reply hi', false, { ...sender, id: owner })
      expect(await wake()).toContain('Use write-reply on the input.')
      await post('/reply hi')
      expect(await wake()).not.toContain('Use write-reply on the input.')
      await botPackages().deleteMany({ _id: bot })
      await agentMessages().deleteMany({ sessionId: channelId })
      count = 0
      await agentConversations().updateOne(
        { sessionId: channelId },
        { $set: { messageCount: 0, agentReadIndex: { [bot]: -1 } } },
      )
    })

    test('every wake shows only what is new, and the Bot reaches the newest post', async () => {
      await post('older')
      expect(await wake()).toContain('older')
      // The screenshot is the oldest unread post, as in #6460.
      await post('screenshot', true)
      await post('first after')

      for (let round = 0; round < 3; round++) {
        const shown = await wake()

        expect(shown).toContain(round === 0 ? 'screenshot' : `new ${String(round)}`)
        if (round === 0)
          expect(JSON.parse(shown.slice(shown.indexOf('{'))).messages[0]).toMatchObject({
            index: 1,
            files: 1,
            getFiles: { tool: 'channel_read', before: 2, limit: 1 },
          })
        await post(`new ${String(round + 1)}`)
      }
      // More than a page was posted behind the screenshot while the Bot was away.
      await post('screenshot again', true)
      for (let i = 0; i < 60; i++) await post(`burst ${String(i)}`)
      const seen: string[] = []

      for (let round = 0; round < 3 && !seen.includes('burst 59'); round++)
        seen.push(...((await wake()).match(/burst \d+/g) ?? []))
      expect(seen).toContain('burst 59')
      expect(new Set(seen).size).toBe(seen.length)
      // Nothing is left unread, and the files of a shown post are still reachable.
      const channel = (await agentConversations().findOne({ sessionId: channelId }))!

      expect(channel.agentReadIndex?.[bot]).toBe(count - 1)
      expect(await wake()).toBe('')
      expect(
        (await readChannelMessages(channel, bot, owner, false, { before: 2, limit: 1 })).messages,
      ).toMatchObject([{ uploads: ['screenshot'] }])
    })

    test('a wake whose posts do not fit together shows the newest and names the rest', async () => {
      const first = count

      for (let i = 0; i < 40; i++) await post('長'.repeat(19_000))
      await post('what do you think?')
      const shown = await wake()

      // As the runtime counts it, with room left for the rest of the turn.
      expect(Buffer.byteLength(JSON.stringify(shown))).toBeLessThan(600 * 1024)
      expect(shown).toContain('what do you think?')
      expect(shown).toContain('長'.repeat(19_000))
      for (let index = first; index < count; index++)
        expect(shown).toContain(`"index": ${String(index)},`)
      expect(shown).toContain(`call channel_read with before ${String(first + 1)} and limit 1`)
      expect(await wake()).toBe('')
    })

    test("a chat's long posts do not hide a short question in another chat", async () => {
      const other = `other-${run}`
      const { _id, ...channel } = (await agentConversations().findOne({ sessionId: channelId }))!

      for (let i = 0; i < 50; i++) await post('長'.repeat(6_000))
      await agentConversations().insertOne({
        ...channel,
        sessionId: other,
        messageCount: 1,
        agentReadIndex: { [bot]: -1 },
      })
      const { _id: _, ...last } = (await agentMessages().findOne({ sessionId: channelId }))!

      await agentMessages().insertOne({
        ...last,
        sessionId: other,
        index: 0,
        messageId: 'other-question',
        parts: [{ type: 'text', text: 'and this question?' }],
      } as never)
      const notices = [channelId, other].map((sessionId) => ({
        source: 'agent.resource',
        metadata: channelNoticeSender('team', { sessionId }, 'chan'),
        renderedText: channelNotice({ sessionId }),
      }))
      const { messages } = await withChannelPosts(bot, owner, notices)

      await agentMessages().deleteMany({ sessionId: other })
      await agentConversations().deleteMany({ sessionId: other })
      expect(messages).toHaveLength(2)
      expect(messages[0]?.renderedText).toContain('Too long to show here')
      expect(messages[1]?.renderedText).toContain('and this question?')
      const prompt = messages.map((message) => message.renderedText).join('\n\n')

      expect(Buffer.byteLength(JSON.stringify(prompt))).toBeLessThan(700 * 1024)
    })

    test('a post shorter than the text that would replace it is always shown', () => {
      expect(inlinePost('short', 3, 0)).toBe('short')
      expect(inlinePost('x'.repeat(1_000), 3, 0)).toContain('before 4 and limit 1')
    })
  },
)
