// Whose request the work a Bot hands over is, with the real senders on a real MongoDB. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { postAsAgent } from '@/lib/agent/channel-chat'
import { channelNoticeSender, withChannelPosts } from '@/lib/agent/channel-wake'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { answerDecision } from '@/lib/agent/decision-answer'
import {
  parseMessageMetadata,
  renderAttributedMessage,
  systemSender,
} from '@/lib/agent/message-metadata'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { reportTask, taskReports } from '@/lib/agent/task-reports'
import { sendAgentThreadMessage } from '@/lib/agent/thread-bridge'
import { remindUnreportedThreads } from '@/lib/agent/thread-unreported'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'

import { askedByOwner, stampChromeAsk } from './asker'

import type { MessageMetadata } from '@/lib/agent/message-metadata'

const [teamId, owner, mate] = Array.from({ length: 3 }, () => new ObjectId().toHexString()) as [
  string,
  string,
  string,
]
const bot = `bot-${teamId}`
const helper = `helper-${teamId}`
const chat = `chat-${teamId}`
const actor = { userId: owner, teamId, sessionId: bot, locale: 'en' }
const sent: MessageMetadata[] = []
const reports: string[] = []
let turns = 0

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test' },
    }),
})
useConversationTurn({
  startConversationTurn: (_data, _target, _text, _source, metadata) => {
    sent.push(metadata)

    return Promise.resolve({ status: 'started', run: Promise.resolve(undefined) })
  },
  executeConversationTurn: (_data, _target, _text, _source, metadata) => {
    sent.push(metadata)

    return Promise.resolve(undefined)
  },
})
useThreadQueue({
  enqueueTaskReport: (id) => {
    reports.push(id)

    return Promise.resolve()
  },
})

async function startTurn(sessionId: string, metadata: unknown) {
  const turnKey = `turn-${String(++turns)}`

  await agentConversations().updateOne(
    { sessionId },
    { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
  )
  await stampChromeAsk({ sessionId, teamId, turnKey, userId: owner }, [{ metadata }])
}

async function askedBy(sessionId: string, id: string) {
  await startTurn(sessionId, {
    version: 1,
    sender: { type: 'user', id, displayName: id },
    source: 'nuphos',
    sentAt: new Date().toISOString(),
  })
  await Bun.sleep(5)
}

const endTurn = (sessionId: string) =>
  agentConversations().updateOne(
    { sessionId },
    { $unset: { 'claudeCodePreviewContext.activeTurnKey': '' } },
  )

/** Whether the conversation that gets the last message, as it is stored, reaches the Chrome. */
async function receiverReaches(sessionId: string) {
  await startTurn(sessionId, parseMessageMetadata(structuredClone(sent.at(-1))))

  return askedByOwner({ userId: owner, sessionId })
}

const handOver = () => sendAgentThreadMessage(actor, helper, 'Open the page')

async function report() {
  const reportId = `r-${String(++turns)}`

  await reportTask(owner, teamId, helper, { reportId, status: 'done', summary: 'Done.' })

  return () => deliverTaskReport(reports.at(-1)!)
}

/** The Bot, or a Task of it, posts in the chat only the owner is in, with both Bots. */
const post = async (via?: string) =>
  postAsAgent(
    chat,
    (await agentConversations().findOne({ sessionId: bot }))!,
    'Open the page',
    [],
    undefined,
    undefined,
    via,
  )

/** Whether the conversation the chat's new posts wake reaches the Chrome, with what it reads. */
async function wokenReaches(sessionId: string) {
  const channel = (await agentConversations().findOne({ sessionId: chat }))!
  const { messages, markRead } = await withChannelPosts(sessionId, owner, [
    {
      source: 'agent.resource',
      metadata: channelNoticeSender(teamId, channel, 'Chat'),
      renderedText: '',
    },
  ])

  await startTurn(sessionId, parseMessageMetadata(structuredClone(messages[0]!.metadata)))
  await markRead()

  return {
    reached: await askedByOwner({ userId: owner, sessionId }),
    text: messages[0]!.renderedText,
  }
}

async function ownerPosts() {
  const { messageCount } = (await agentConversations().findOne({ sessionId: chat }))!

  await agentMessages().insertOne({
    sessionId: chat,
    userId: owner,
    teamId,
    index: messageCount,
    messageId: `owner-${String(messageCount)}`,
    role: 'user',
    parts: [{ type: 'text', text: 'Do it' }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: owner, displayName: owner },
      source: 'nuphos',
      sentAt: new Date().toISOString(),
    },
    createdAt: new Date(),
  } as never)
  await agentConversations().updateOne({ sessionId: chat }, { $inc: { messageCount: 1 } })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('work handed over keeps who asked for it', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(owner), role: 'ADMIN' }],
    } as never)
  })

  beforeEach(async () => {
    const base = { teamId, userId: owner, firstMessage: '', messageCount: 0, createdAt: new Date() }

    await agentConversations().insertMany([
      { ...base, sessionId: bot, title: 'Bot' },
      { ...base, sessionId: helper, title: 'Helper', parentSessionId: bot },
      {
        ...base,
        sessionId: chat,
        title: 'Chat',
        kind: 'channel',
        group: true,
        generalAccess: 'none',
        agentSessionIds: [bot, helper],
      },
    ] as never)
  })

  afterEach(async () => {
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $in: [bot, helper, chat] } })
    await taskReports().deleteMany({ teamId })
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test("a Bot that wakes by itself after a teammate's request hands it over as theirs", async () => {
    await askedBy(bot, mate)
    await askedBy(bot, owner)
    await endTurn(bot)
    await handOver()
    expect(await receiverReaches(helper)).toBe(false)
  })

  test("the owner's request, handed over in its turn or after it, reaches the Chrome", async () => {
    await askedBy(bot, owner)
    await handOver()
    expect(await receiverReaches(helper)).toBe(true)
    await endTurn(bot)
    await handOver()
    expect(await receiverReaches(helper)).toBe(true)
  })

  test("a teammate's request handed over stays theirs after the owner's next turn", async () => {
    await askedBy(bot, mate)
    await handOver()
    await askedBy(bot, owner)
    expect(await receiverReaches(helper)).toBe(false)
  })

  test('a report keeps who asked when it was made, whenever it is delivered', async () => {
    await askedBy(helper, mate)
    await askedBy(helper, owner)
    await endTurn(helper)
    const deliverLate = await report()

    await askedBy(helper, owner)
    await deliverLate()
    expect(await receiverReaches(bot)).toBe(false)
  })

  test("a report on the owner's request reaches the Chrome", async () => {
    await askedBy(helper, owner)
    await (
      await report()
    )()
    expect(await receiverReaches(bot)).toBe(true)
  })

  test("a teammate's request a Bot brings to the owner's chat stays theirs for the other Bot", async () => {
    await askedBy(bot, mate)
    await post()
    const woken = await wokenReaches(helper)

    expect(woken.reached).toBe(false)
    expect(woken.text).toContain('Open the page')
    expect(woken.text).not.toContain('askedByOthers')
  })

  test('so it does when the Bot posts by itself, after a turn of the owner', async () => {
    await askedBy(bot, mate)
    await askedBy(bot, owner)
    await endTurn(bot)
    await post()
    expect((await wokenReaches(helper)).reached).toBe(false)
  })

  test("a Task posting in its Bot's name keeps its own request", async () => {
    await askedBy(bot, owner)
    await askedBy(helper, mate)
    await post(helper)
    expect((await wokenReaches(helper)).reached).toBe(false)
  })

  test("the owner's request brought to the chat reaches the Chrome", async () => {
    await askedBy(bot, owner)
    await post()
    expect((await wokenReaches(helper)).reached).toBe(true)
  })

  test('the owner answering there asks the Bot that wrote, and the other one once it read the post', async () => {
    await askedBy(bot, mate)
    await post()
    expect((await wokenReaches(helper)).reached).toBe(false)
    await ownerPosts()
    expect((await wokenReaches(bot)).reached).toBe(true)
    expect((await wokenReaches(helper)).reached).toBe(true)
  })

  test("the notice of a Task that ended without reporting carries the Task's request", async () => {
    await askedBy(bot, owner)
    for (const [who, reaches] of [
      [owner, true],
      [mate, false],
    ] as const) {
      const wokeId = `woke-${who}`

      await agentConversations().updateOne(
        { sessionId: helper },
        { $unset: { mexericaChromeAsks: '' } },
      )
      await askedBy(helper, who)
      await agentMessages().insertOne({
        sessionId: helper,
        userId: owner,
        index: ++turns,
        messageId: wokeId,
        role: 'user',
        parts: [],
        createdAt: new Date(),
      } as never)
      await remindUnreportedThreads(
        (await agentConversations().findOne({ sessionId: helper }))!,
        [
          {
            id: `reminder-${who}`,
            source: 'agent.resource',
            metadata: systemSender(`nuphos:thread-reminder:${bot}:${wokeId}`, 'Nuphos'),
          },
        ],
        (_data, _target, _text, _source, metadata) => {
          sent.push(metadata)

          return Promise.resolve({ run: Promise.resolve() })
        },
      )
      expect(await receiverReaches(bot)).toBe(reaches)
    }
  })

  test("an answer told to another conversation carries the asking Bot's request", async () => {
    await askedBy(helper, owner)
    for (const [who, reaches] of [
      [owner, true],
      [mate, false],
    ] as const) {
      const id = `q-${who}`

      await askedBy(bot, who)
      await endTurn(bot)
      await agentConversations().updateOne({ sessionId: bot }, {
        $set: {
          inputRequests: [
            { id, question: 'Which page?', status: 'open', askedAt: new Date(), about: [helper] },
          ],
        },
      } as never)
      sent.length = 0
      await answerDecision({
        conversation: (await agentConversations().findOne({ sessionId: bot }))!,
        requestId: id,
        answer: { text: 'The first' },
        actor: { id: owner, displayName: 'Owner' },
        teamId,
      } as never)
      expect(sent).toHaveLength(2)
      expect(await receiverReaches(helper)).toBe(reaches)
    }
  })

  test('the mark is stored but never shown to the model, and only on what a Bot sends', async () => {
    await askedBy(bot, mate)
    await handOver()
    const metadata = sent.at(-1)!

    expect(parseMessageMetadata(metadata)).toMatchObject({ askedByOthers: true })
    expect(renderAttributedMessage('m1', 'Open the page', metadata)).not.toContain('askedByOthers')
    expect(
      parseMessageMetadata({
        ...metadata,
        source: 'nuphos',
        sender: { type: 'user', id: owner, displayName: owner },
      }),
    ).not.toHaveProperty('askedByOthers')
  })
})
