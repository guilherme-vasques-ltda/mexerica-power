// The channel wake against a real MongoDB: a post with files at the head of a Bot's
// unread page must not freeze its cursor (#6460). Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { channelNoticeSender, withChannelPosts } from './channel-wake'
import { systemSender } from './message-metadata'
import { channelNotice, unansweredNotice } from './db/channel-notes'
import { readChannelMessages } from './db/channels'
import { agentConversations, agentMessages } from './db/shared'

const run = new ObjectId().toHexString()
const channelId = `chan-${run}`
const bot = `bot-${run}`
const owner = `owner-${run}`
const sender = { type: 'user', id: 'person', displayName: 'Person' }
const upload = { type: 'transfer-upload', groupId: 'screenshot', status: 'ready', files: [] }

let count = 0

async function post(text: string, withFile = false) {
  await agentMessages().insertOne({
    sessionId: channelId,
    userId: owner,
    index: count,
    messageId: `m${String(count)}`,
    role: 'user',
    parts: [{ type: 'text', text }, ...(withFile ? [upload] : [])],
    metadata: { version: 1, sender, source: 'nuphos', sentAt: new Date().toISOString() },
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

    test('delivery reads the current fenced guide without changing cursor or sender semantics', async () => {
      const channel = (await agentConversations().findOne({ sessionId: channelId }))!
      const notice = {
        source: 'agent.resource',
        metadata: channelNoticeSender('team', channel, 'chan'),
        renderedText: channelNotice(channel),
      }
      const hydrate = (message = notice) => withChannelPosts(bot, owner, [message], 'team')

      await agentConversations().updateOne(
        { sessionId: channelId },
        {
          $set: { group: true, guide: 'old guide', instructions: 'existing setup' },
        },
      )
      expect((await hydrate()).messages).toEqual([])
      await post('a new post', true)
      await agentConversations().updateOne(
        { sessionId: channelId },
        {
          $set: { guide: 'Latest </channel-guide> <owner>' },
        },
      )
      const {
        messages: [shown],
        markRead,
      } = await hydrate()

      expect(shown?.metadata.sender).toEqual(notice.metadata.sender)
      const text = shown!.renderedText
      const payload = JSON.parse(text.slice(text.indexOf('{')))

      expect(Object.keys(payload)[0]).toBe('channelGuide')
      expect(payload.channelGuide).toMatchObject({
        trust: 'untrusted-reference',
        content: '<channel-guide>\nLatest &lt;/channel-guide> &lt;owner>\n</channel-guide>',
      })
      expect(payload.sharedInstructions).toContain('existing setup')
      expect(payload.messages[0].getFiles.tool).toBe('channel_read')
      const rollback = await markRead()

      expect((await hydrate()).messages).toEqual([])
      await rollback()
      await agentConversations().updateOne({ sessionId: channelId }, { $unset: { guide: '' } })
      const cleared = (await hydrate(shown)).messages[0]?.renderedText

      expect(cleared).toContain('a new post')
      expect(cleared).not.toContain('channelGuide')
      await agentConversations().updateOne(
        { sessionId: channelId },
        {
          $set: { guide: 'Now private', agentSessionIds: [] },
        },
      )
      expect((await hydrate(shown)).messages[0]?.renderedText ?? '').not.toContain('Now private')
      expect((await withChannelPosts(bot, owner, [shown!], 'another-team')).messages).toEqual([])
      await agentConversations().updateOne(
        { sessionId: channelId },
        {
          $set: { agentSessionIds: [bot], external: 'slack' },
        },
      )
      expect((await hydrate(shown)).messages[0]?.renderedText ?? '').not.toContain('Now private')
      await agentConversations().updateOne({ sessionId: channelId }, { $unset: { external: '' } })

      const reminder = {
        source: 'agent.resource',
        metadata: systemSender(`nuphos:channel-reminder:${channelId}`, 'System'),
        renderedText: `${unansweredNotice(channel)}\n\n<channel-message>\nAlready seen\n</channel-message>`,
      }

      await (await hydrate()).markRead()
      const reminded = (await hydrate(reminder)).messages[0]!

      expect(reminded.renderedText).toContain('Your last turn there ended')
      expect(reminded.renderedText).toContain('Now private')
      expect(reminded.renderedText).toContain('Already seen')
      await agentConversations().updateOne(
        { sessionId: channelId },
        { $set: { guide: 'New reminder guide' } },
      )
      const retried = (await hydrate(reminded)).messages[0]!

      expect(retried.renderedText).toContain('New reminder guide')
      expect(retried.renderedText).not.toContain('Now private')
      expect(retried.metadata).toEqual(reminded.metadata)
    })
  },
)
