// A channel's turn reads the recent history only, so nothing may depend on the rest of it:
// an old message delivered again is neither stored twice nor takes the place of what followed.
// Against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { closeDb, connectDb, db } from '@/lib/db'
import { persistAcceptedConversationTurn } from '@/routes/agent/transcript'
import { buildMessagesForDiscordTurn, syncDiscordThread } from '@/routes/discord/transcript'
import { buildMessagesForLarkTurn } from '@/routes/lark/transcript'
import { buildMessagesForRenderedTurn } from '@/routes/slack/messages'

import { setupAgentIndexes } from './db/events'
import { agentConversations, agentMessages } from './db/shared'
import { appendTranscriptMessages } from './db/transcript'
import { systemSender } from './message-metadata'
import { TURN_HISTORY_TAIL } from './turn-history'
import { installTurnRunner, resetTurnRunner } from './turn-runner'

import type { UIMessage } from 'ai'

const SESSION = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const STORED = TURN_HISTORY_TAIL + 100
const scope = { sessionId: SESSION, teamId: TEAM, guildId: 'guild', generation: 1 }
const metadata = systemSender('nuphos', 'Nuphos')
const threadLog = () => db().collection('discord_session_messages')
const text = (value: string) => [{ type: 'text' as const, text: value }]

const accept = (messages: UIMessage[]) =>
  persistAcceptedConversationTurn({
    sessionId: SESSION,
    userId: OWNER,
    teamId: TEAM,
    messages,
    firstMessage: 'a later message',
    locale: 'en-US',
    credentialAccess: undefined,
  })
const storedIds = async () =>
  (await agentMessages().find({ sessionId: SESSION }).sort({ index: 1 }).toArray()).map(
    (message) => message.messageId,
  )
/** Has the thread say something, `second` seconds into it. */
const said = (messageId: string, second: number) =>
  threadLog().insertOne({
    ...scope,
    _id: `${SESSION}:${messageId}` as never,
    messageId,
    authorDiscordUserId: 'someone',
    authorName: 'Someone',
    text: `said ${messageId}`,
    recordedAt: new Date(Date.UTC(2026, 0, 1) + second * 1000),
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a channel turn in a long session', () => {
  let before: string[]

  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(TEAM, OWNER)
    await setupAgentIndexes()
    installTurnRunner({ hasActiveAgentRunForSession: async () => false })
  })
  beforeEach(async () => {
    await agentMessages().deleteMany({ sessionId: SESSION })
    await agentConversations().deleteMany({ sessionId: SESSION })
    await threadLog().deleteMany({ sessionId: SESSION })
    await appendTranscriptMessages({
      sessionId: SESSION,
      userId: OWNER,
      teamId: TEAM,
      title: '',
      firstMessage: 'the first message',
      // Even ones came from the thread, odd ones are the agent's.
      messages: Array.from({ length: STORED }, (_, n) =>
        n % 2
          ? { id: `reply-${String(n)}`, role: 'assistant' as const, parts: text('done') }
          : { id: `discord-${String(1000 + n)}`, role: 'user' as const, parts: text('go') },
      ),
      agentRuntime: 'claude-code',
      preserveTitle: true,
    })
    before = await storedIds()
  })
  afterAll(async () => {
    resetTurnRunner()
    await agentMessages().deleteMany({ sessionId: SESSION })
    await agentConversations().deleteMany({ sessionId: SESSION })
    await threadLog().deleteMany({ sessionId: SESSION })
    await removeTestTeam(TEAM)
    await closeDb()
  })

  test('a Slack message older than what the turn read is not stored again', async () => {
    const redelivered = before[2]!
    const messages = await buildMessagesForRenderedTurn({
      sessionId: SESSION,
      userId: OWNER,
      teamId: TEAM,
      messageId: redelivered,
      renderedText: 'delivered again',
    })

    expect(messages.map((message) => message.id)).toEqual([
      ...before.slice(-TURN_HISTORY_TAIL),
      redelivered,
    ])
    await accept(messages)
    expect(await storedIds()).toEqual(before)
  })

  test('a Lark or WhatsApp turn adds what it carried and its own message after everything', async () => {
    const messages = await buildMessagesForLarkTurn({
      sessionId: SESSION,
      userId: OWNER,
      teamId: TEAM,
      renderedText: 'next',
      metadata,
      // One was stored long ago, the other never ran.
      carried: [before[4]!, 'waiting'].map((id) => ({
        id,
        renderedText: 'queued',
        source: 'lark',
        receivedAt: '',
      })),
    })

    expect(messages).toHaveLength(TURN_HISTORY_TAIL + 3)
    await accept(messages)
    expect(await storedIds()).toEqual([...before, 'waiting', messages.at(-1)!.id])
    const conversation = await agentConversations().findOne({ sessionId: SESSION })

    expect(conversation?.firstMessage).toBe('the first message')
    expect(conversation?.messageCount).toBe(STORED + 2)
  })

  test('a Discord turn takes only what the thread said and the session lacks', async () => {
    for (const [n, id] of before.entries()) if (n % 2 === 0) await said(id.slice(8), n)
    // Said early on, and never stored.
    await said('5000', 5)
    const { messages } = await buildMessagesForDiscordTurn({
      scope,
      ownerUserId: OWNER,
      messageId: '6000',
      renderedText: 'next',
      metadata,
      carried: [],
    })

    expect(messages.map((message) => message.id)).toEqual([
      ...before.slice(-TURN_HISTORY_TAIL),
      'discord-5000',
      'discord-6000',
    ])
    await syncDiscordThread(scope, OWNER)
    expect(await storedIds()).toEqual([...before, 'discord-5000'])
  })
})
