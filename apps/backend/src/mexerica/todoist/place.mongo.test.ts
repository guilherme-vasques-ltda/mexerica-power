import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { channelNoticeSender, withChannelPosts } from '@/lib/agent/channel-wake'
import { agentConversations } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import * as admission from '@/lib/agent/run-admission'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerMetadata } from '@/lib/agent/trigger-executor'
import { closeDb } from '@/lib/db'

import { stampChromeAsk } from '../chrome-extension/asker'
import { withAskedBy } from '../own-request/mark'

import { BOT, open, otherId, reset, restore, teamId, userId } from './harness.fixture'
import { turnPlace } from './place'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const DM = 'todoist-dm'
const ROOM = 'todoist-room'
const WORK = 'todoist-work'
const HELPER = 'todoist-helper'
const trigger = new ObjectId()
const all = [BOT, DM, ROOM, WORK, HELPER]
const spies: { mockRestore(): void }[] = []
let channels: string[]

/** The turn as the server stamps it on the conversation, and as a tool then sees it. */
async function turn(
  sessionId: string,
  origin: 'user' | 'trigger',
  more: {
    channels?: string[]
    scheduled?: boolean
    /** What opened the turn besides its chats' new posts. */
    by?: MessageMetadata[]
    /** The answer to a Bot's question: it speaks in the chat, whose posts were already read. */
    answers?: boolean
    unrecorded?: boolean
    ctx?: object
  } = {},
) {
  channels = more.channels ?? []
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        claudeCodePreviewContext: {
          activeTurnKey: 'turn',
          activeTurnOrigin: origin,
          ...(more.scheduled && { activeScheduledTriggerId: trigger.toHexString() }),
        },
      } as never,
    },
  )

  if (!more.unrecorded)
    await stampChromeAsk({ sessionId, teamId, turnKey: 'turn', userId, channelIds: channels }, [
      ...(more.answers ? [] : (await Promise.all(channels.map(notice))).flat()),
      ...(more.by ?? []).map((each) => ({ metadata: each })),
    ])

  return turnPlace({
    userId,
    teamId,
    sessionId,
    turnKey: 'turn',
    turnOrigin: origin,
    turnHuman: origin === 'user',
    // Every Bot's turn carries a role; only a Work in the app has none.
    ...(sessionId === BOT && { bergaRole: 'member' }),
    ...more.ctx,
  } as unknown as PreviewToolContext)
}

const person = { type: 'user', id: userId, displayName: 'Ana' }
const metadata = (sender: object, source: string, more: object = {}) =>
  ({ version: 1, sender, source, sentAt: new Date().toISOString(), ...more }) as MessageMetadata
const typed = () => metadata(person, 'nuphos')
const fired = (kind: 'scheduled' | 'webhook' | 'event') =>
  triggerMetadata({ _id: trigger, teamId, userId, name: 'Toda manhã' } as AgentTrigger, kind)
/** A message another conversation of the same person sends, as the server delivers it. */
const fromAgent = (more: object = {}) =>
  metadata({ type: 'agent', id: HELPER, displayName: 'Ajudante' }, 'agent.thread', {
    sourceSessionId: HELPER,
    ...more,
  })

/** A new post in a chat, which wakes the Bot there. */
async function post(chat: string, by: MessageMetadata) {
  const { messageCount } = (await agentConversations().findOne({ sessionId: chat }))!

  await agentMessages().insertOne({
    sessionId: chat,
    userId,
    teamId,
    index: messageCount,
    messageId: `${chat}-${String(messageCount)}`,
    role: 'user',
    parts: [{ type: 'text', text: 'Veja minhas tarefas' }],
    metadata: by,
    createdAt: new Date(),
  } as never)
  await agentConversations().updateOne({ sessionId: chat }, { $inc: { messageCount: 1 } })
}

/** The notice of a chat's new posts, as the server hands it to the Bot. */
async function notice(chat: string) {
  const channel = (await agentConversations().findOne({ sessionId: chat }))!
  const { messages } = await withChannelPosts(BOT, userId, [
    {
      source: 'agent.resource',
      metadata: channelNoticeSender(teamId, channel, 'Chat'),
      renderedText: '',
    },
  ])

  return messages.map((message) => ({ metadata: message.metadata }))
}

// The real reading of where a turn is answered, on real Mongo: only the running turn is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('where a Bot may use Todoist', () => {
  beforeAll(() => open(process.env.TEST_MONGODB_URI))
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: all } })
    await agentMessages().deleteMany({ sessionId: { $in: all } })
    await agentTriggers().deleteOne({ _id: trigger })
    restore()
    await closeDb()
  })
  beforeEach(async () => {
    await reset()
    await agentMessages().deleteMany({ sessionId: { $in: all } })
    await agentTriggers().deleteOne({ _id: trigger })
    await agentConversations().deleteMany({ sessionId: { $in: [DM, ROOM, WORK, HELPER] } })
    const room = {
      userId,
      teamId,
      kind: 'channel',
      agentSessionIds: [BOT],
      generalAccess: 'none',
      messageCount: 0,
    }

    await agentConversations().insertMany([
      { ...room, sessionId: DM },
      { ...room, sessionId: ROOM, participantIds: [otherId] },
      { sessionId: WORK, userId, teamId, generalAccess: 'none', metadata: { source: 'app' } },
      { sessionId: HELPER, userId, teamId, avatar: '05-rembrandt', title: 'Ajudante' },
    ] as never)
    await agentTriggers().insertOne({
      _id: trigger,
      teamId,
      userId,
      targetSessionId: BOT,
      triggerType: 'cron',
      enabled: true,
    } as never)
    spies.push(
      spyOn(admission, 'activeRunForSession').mockImplementation(
        async () =>
          ({ streamId: 's', actorUserId: userId, startedAt: '', channelIds: channels }) as never,
      ),
      spyOn(admission, 'runChannels').mockImplementation(async () => channels),
    )
  })
  afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore()
  })

  /** The person's schedule, fired in the conversation itself. */
  const scheduled = async (sessionId: string) => {
    await agentTriggers().updateOne({ _id: trigger }, { $set: { targetSessionId: sessionId } })

    return turn(sessionId, 'trigger', { scheduled: true, by: [fired('scheduled')] })
  }

  test('the person’s private chat with the Bot, whose posts wake it', async () => {
    await post(DM, typed())
    expect(await turn(BOT, 'trigger', { channels: [DM] })).toBe('chat')
  })

  test('a Work the person writes in', async () => {
    expect(await turn(WORK, 'user', { by: [typed()] })).toBe('chat')
  })

  test('their schedules, where nobody is there to answer', async () => {
    await post(DM, fired('scheduled'))
    expect(await turn(BOT, 'trigger', { channels: [DM] })).toBe('schedule')
    expect(await scheduled(BOT)).toBe('schedule')
    expect(await scheduled(WORK)).toBe('schedule')
  })

  test('a turn that goes on after a question or a pause keeps whose request it was', async () => {
    const answer = withAskedBy(systemSender('nuphos:decision', 'Nuphos'), userId)

    await post(DM, typed())
    expect(await turn(BOT, 'trigger', { channels: [DM] })).toBe('chat')
    expect(await turn(BOT, 'trigger', { channels: [DM], by: [answer], answers: true })).toBe('chat')
  })

  test('the leader cannot read even in a private chat', async () => {
    await post(DM, typed())
    expect(await turn(BOT, 'trigger', { channels: [DM], ctx: { bergaRole: 'leader' } })).toBeNull()
  })

  test('never what another conversation asks, whoever asked it there', async () => {
    for (const by of [fromAgent(), fromAgent({ askedByOthers: true })])
      for (const sessionId of [BOT, WORK])
        for (const origin of ['user', 'trigger'] as const)
          expect(await turn(sessionId, origin, { by: [by], ctx: { turnHuman: false } })).toBeNull()
  })

  test('never what comes from outside, though it lands in the private chat', async () => {
    for (const kind of ['webhook', 'event'] as const) {
      await post(DM, fired(kind))
      expect(await turn(BOT, 'trigger', { channels: [DM] })).toBeNull()
      // Nor when the person writes before the Bot reads it.
      await post(DM, typed())
      expect(await turn(BOT, 'trigger', { channels: [DM] })).toBeNull()
    }
  })

  test('never a schedule in a Work others read', async () => {
    for (const shared of [
      { participantIds: [otherId], generalAccess: 'none' as const },
      { participantIds: [], generalAccess: 'reply' as const },
      { participantIds: [], generalAccess: 'view' as const },
    ]) {
      await agentConversations().updateOne({ sessionId: WORK }, { $set: shared })
      expect(await scheduled(WORK)).toBeNull()
    }
  })

  test('never a channel others are in, a webhook, Slack or another person’s turn', async () => {
    await post(DM, typed())
    await post(ROOM, typed())
    expect(await turn(BOT, 'trigger', { channels: [ROOM] })).toBeNull()
    expect(await turn(BOT, 'trigger', { channels: [DM, ROOM] })).toBeNull()
    expect(await turn(BOT, 'trigger', { by: [fired('webhook')] })).toBeNull()
    expect(
      await turn(BOT, 'trigger', { channels: [DM], ctx: { slackThread: { channel: 'c' } } }),
    ).toBeNull()
    expect(
      await turn(BOT, 'user', {
        by: [typed()],
        ctx: { userId: otherId, conversationOwnerUserId: userId },
      }),
    ).toBeNull()
  })

  test('never a Work shared with others, or a turn that already ended', async () => {
    await agentConversations().updateOne(
      { sessionId: WORK },
      { $set: { participantIds: [otherId] } },
    )
    expect(await turn(WORK, 'user', { by: [typed()] })).toBeNull()
    await post(DM, typed())
    expect(await turn(BOT, 'trigger', { channels: [DM], ctx: { turnKey: 'old' } })).toBeNull()
  })

  test('never a turn whose request was not recorded', async () => {
    await post(DM, typed())
    await agentConversations().updateOne({ sessionId: BOT }, { $unset: { mexericaChromeAsks: '' } })
    expect(await turn(BOT, 'trigger', { channels: [DM], unrecorded: true })).toBeNull()
  })
})
