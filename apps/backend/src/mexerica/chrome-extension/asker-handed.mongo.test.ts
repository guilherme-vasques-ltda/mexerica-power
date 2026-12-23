// Whose request the work a Bot hands over is, with the real senders on a real MongoDB. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata, renderAttributedMessage } from '@/lib/agent/message-metadata'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { reportTask, taskReports } from '@/lib/agent/task-reports'
import { sendAgentThreadMessage } from '@/lib/agent/thread-bridge'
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
    ] as never)
  })

  afterEach(async () => {
    await agentConversations().deleteMany({ teamId })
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
