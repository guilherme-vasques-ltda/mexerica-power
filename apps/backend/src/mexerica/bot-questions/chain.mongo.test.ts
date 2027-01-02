import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { reportTask, taskReports } from '@/lib/agent/task-reports'
import { sendAgentThreadMessage, startThreadTurn } from '@/lib/agent/thread-bridge'
import { threadToolModule } from '@/lib/claude-code-preview/preview-tools/threads'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { confirmBotDeletion } from '@/mexerica/bot-deletion/request'
import { botDeletions } from '@/mexerica/bot-deletion/store'
import { followSteer } from '@/mexerica/chrome-extension/request-trace'
import { threadShareGate } from '@/mexerica/reserved-bots/threads'
import { agent } from '@/routes/agent'

import { stampBotPass } from './stamp'
import { eraseQuestionUsage, QUESTION_USAGE_COLLECTION } from './usage'

import type { RefusalReason } from './refusal'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const [a, b, c, d, e, helper, plain, berga] = Array.from({ length: 8 }, () =>
  crypto.randomUUID(),
) as [string, string, string, string, string, string, string, string]
const actor = (sessionId: string) => ({ sessionId, userId, teamId, locale: 'pt-BR' })
const owner = { userId, teamId }
const metadata = new Map<string, MessageMetadata>()
const delivered: MessageMetadata[] = []
const reports: string[] = []
const app = new Hono().route('/agent', agent).onError(errorHandler)
let token: string
let offline = false
const original = { ...config.mexericaBotQuestions }
const usage = () => db().collection<{ teamId: string; count: number }>(QUESTION_USAGE_COLLECTION)
const row = (sessionId: string) => agentConversations().findOne({ sessionId })
const send = (from: string, to: string) => sendAgentThreadMessage(actor(from), to, 'Can you help?')

useConversationChatRoute({
  resolveConversationChatRuntime: async () => {
    if (offline) throw new Error('Sign in to AI')

    return { runtime: 'claude-code' }
  },
})
useConversationTurn({
  startConversationTurn: async (_data, target, _text, _source, mark) => {
    delivered.push(mark)
    metadata.set(target.sessionId, mark)

    return { status: 'started', run: Promise.resolve() }
  },
  executeConversationTurn: async (_data, target, _text, _source, mark) => {
    delivered.push(mark)
    metadata.set(target.sessionId, mark)
  },
})
useThreadQueue({
  enqueueTaskReport: async (id) => {
    reports.push(id)
  },
})

async function open(sessionId: string, mark = metadata.get(sessionId), resumed = false) {
  const turnKey = crypto.randomUUID()
  const before = (await row(sessionId))?.mexericaBotPass

  await agentConversations().updateOne(
    { sessionId },
    { $set: { 'claudeCodePreviewContext.activeTurnKey': turnKey } },
  )
  await stampBotPass({ sessionId, teamId, turnKey, resumed, before }, [{ metadata: mark }])

  return turnKey
}

async function chain() {
  await send(a, b)
  await open(b)
  await send(b, c)
  await open(c)
  await send(c, d)
  await open(d)
}

async function deleteBot(sessionId: string, name: string) {
  await agentConversations().updateOne(
    { sessionId },
    { $set: { archivedAt: new Date() }, $unset: { claudeCodePreviewContext: '' } },
  )
  await confirmBotDeletion(owner, sessionId, name)
}

async function view(sessionId: string) {
  const response = await app.request(
    `/agent/conversations/${sessionId}?teamId=${teamId}&runtimeState=omit`,
    { headers: { Authorization: `Bearer ${token}` } },
  )

  expect(response.status).toBe(200)

  return (await response.json()) as {
    title: string
    timelineEvents: { kind: string; reason: string; text: string; at: string }[]
    messages: unknown[]
  }
}

async function expectRefusal(from: string, to: string, reason: RefusalReason) {
  await expect(send(from, to)).rejects.toMatchObject({
    code: `bot_question_${reason}`,
    message: expect.stringContaining(`Question refused (${reason}):`),
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'direct questions with real MongoDB and a turn double',
  () => {
    beforeAll(async () => {
      await connectDb()
      const now = new Date()

      await teams().insertOne({
        _id: new ObjectId(teamId),
        name: 'Question test team',
        ownerID: new ObjectId(userId),
        avatarUrl: '',
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: now }],
      })
      await users().insertOne({
        _id: new ObjectId(userId),
        name: 'Owner',
        username: `owner-${userId}`,
        email: userId,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      token = await createUserSession(userId)
    })

    beforeEach(async () => {
      offline = false
      delivered.length = 0
      reports.length = 0
      metadata.clear()
      Object.assign(config.mexericaBotQuestions, { enabled: true, perDay: 2 })
      const base = { ...owner, firstMessage: '', messageCount: 0, createdAt: new Date() }
      const bots = [a, b, c, d, e].map((sessionId, index) => ({
        ...base,
        sessionId,
        title: `Agent ${String.fromCharCode(65 + index)}`,
        avatar: '07-ada',
      }))

      await agentConversations().insertMany([
        ...bots,
        { ...base, sessionId: helper, title: 'Helper', parentSessionId: d },
        { ...base, sessionId: plain, title: 'Conversation' },
        { ...base, sessionId: berga, title: 'Berga', metadata: { source: BERGA_SOURCE } },
      ] as AgentConversation[])
      await open(a)
    })

    afterEach(async () => {
      await Promise.all([
        agentConversations().deleteMany({ teamId }),
        agentMessages().deleteMany({ sessionId: { $in: [a, b, c, d, e, helper, plain, berga] } }),
        botDeletions().deleteMany({ teamId }),
        taskReports().deleteMany({ teamId }),
        eraseQuestionUsage({ teamId }),
      ])
    })

    afterAll(async () => {
      Object.assign(config.mexericaBotQuestions, original)
      await teams().deleteOne({ _id: new ObjectId(teamId) })
      await users().deleteOne({ _id: new ObjectId(userId) })
      await userSessions().deleteMany({ userId })
      await closeDb()
    })

    test('four Bots pass a question on and the fourth pass is refused with its reason', async () => {
      await chain()
      await expectRefusal(d, a, 'passes')
      await expectRefusal(d, e, 'passes')
      const now = new Date()

      await agentMessages().insertOne({
        sessionId: d,
        userId,
        messageId: crypto.randomUUID(),
        index: 0,
        role: 'user',
        parts: [{ type: 'text', text: 'Can you help?' }],
        metadata: metadata.get(d),
        createdAt: now,
        updatedAt: now,
      })
      await agentConversations().updateOne({ sessionId: d }, { $set: { messageCount: 1 } })
      await send(d, c)
      expect(delivered).toHaveLength(4)
      expect(metadata.get(c)?.botPass).toEqual({ passes: 3, waiting: [[a, b]] })
      const detail = await view(d)

      expect(detail.timelineEvents).toContainEqual({
        kind: 'bot_question_refused',
        reason: 'passes',
        text: 'A pergunta não foi enviada para Agent E: ela já tinha passado 3 vezes entre Agentes. Escreva aqui para continuar.',
        at: expect.any(String),
      })
      expect(detail).not.toHaveProperty('mexericaBotPass')
      expect(detail).not.toHaveProperty('mexericaQuestionRefusals')
      expect(detail.messages).toHaveLength(1)
      expect(detail.messages[0]).toHaveProperty('metadata.source', 'agent.thread')
      expect(detail.messages[0]).not.toHaveProperty('metadata.botPass')
    })

    test('the sending tool rejects a supplied count and delivers the refusal to the Agent', async () => {
      await chain()
      const tools = threadToolModule({ publish: async () => {} }).handlers(
        actor(d) as PreviewToolContext,
      )
      const input = { threadId: e, label: 'Ask Agent', prompt: 'Can you help?' }

      const forged = await tools.send_message_to_thread!({
        ...input,
        botPass: { passes: 0, waiting: [[e]] },
      })

      expect(forged).toMatchObject({ isError: true })
      expect(JSON.stringify(forged)).toContain('unrecognized_keys')
      const refused = await tools.send_message_to_thread!(input)

      expect(refused).toMatchObject({ isError: true })
      expect(JSON.stringify(refused)).toContain('Question refused (passes):')
      expect(delivered).toHaveLength(3)
    })

    test('a Bot past its daily questions is refused and the chat says so', async () => {
      await send(a, b)
      await send(a, c)
      await expectRefusal(a, e, 'daily')
      expect(delivered).toHaveLength(2)
      expect((await view(a)).timelineEvents[0]?.text).toContain('limite de 2 perguntas')
    })

    test('simultaneous questions never cross the daily limit', async () => {
      config.mexericaBotQuestions.perDay = 5
      const results = await Promise.allSettled(Array.from({ length: 20 }, () => send(a, b)))

      expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(5)
      expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(15)
      expect(delivered).toHaveLength(5)
      expect((await usage().findOne({ teamId }))?.count).toBe(5)
      expect(
        (await view(a)).timelineEvents.filter(({ reason }) => reason === 'daily'),
      ).toHaveLength(1)
    })

    test('a Bot deleted in the middle of a chain is refused as deleted', async () => {
      await send(a, b)
      await open(b)
      await deleteBot(c, 'Agent C')
      await expectRefusal(b, c, 'deleted')
      expect((await view(b)).timelineEvents[0]?.text).toContain('esse Agente foi apagado')
      expect(delivered).toHaveLength(1)
    })

    const reasons: RefusalReason[] = [
      'passes',
      'unknown',
      'deleted',
      'unavailable',
      'daily',
      'self',
    ]

    test.each(reasons)(
      'every refusal reason leaves one line in the conversation (%s)',
      async (reason) => {
        let target = b

        switch (reason) {
          case 'passes':
            await open(a, {
              ...systemSender('nuphos', 'Mexerica'),
              source: 'agent.thread',
              sender: { type: 'agent', id: c, displayName: 'Agent C' },
              sourceSessionId: c,
              botPass: { passes: 3, waiting: [[c]] },
            })
            break
          case 'unknown':
            target = 'missing'
            break
          case 'deleted':
            await deleteBot(b, 'Agent B')
            break
          case 'unavailable':
            offline = true
            break
          case 'daily':
            await send(a, c)
            await send(a, d)
            break
          case 'self':
            target = a
            break
        }
        await expectRefusal(a, target, reason)
        await expectRefusal(a, target, reason)
        expect((await view(a)).timelineEvents.filter((event) => event.reason === reason)).toEqual([
          {
            kind: 'bot_question_refused',
            reason,
            text: expect.any(String),
            at: expect.any(String),
          },
        ])
      },
    )

    test('delegation, reports and plain conversations count nothing', async () => {
      await startThreadTurn({
        ...actor(berga),
        targetSessionId: a,
        messageId: crypto.randomUUID(),
        prompt: 'Work',
        askedFrom: { sessionId: b, at: new Date().toISOString() },
      })
      expect(metadata.get(a)).not.toHaveProperty('botPass')
      await send(berga, b)
      await send(a, plain)
      await send(plain, b)
      await send(d, helper)
      await reportTask(userId, teamId, helper, {
        reportId: 'done',
        status: 'done',
        summary: 'Done.',
      })
      await deliverTaskReport(reports[0]!)
      expect(delivered).toHaveLength(6)
      expect(await usage().countDocuments({ teamId })).toBe(0)
      expect((await view(a)).timelineEvents).toEqual([])
    })

    test('two Bots answering each other stop at the third question', async () => {
      config.mexericaBotQuestions.perDay = 10
      for (let index = 0; index < 3; index++) {
        await send(a, b)
        await open(b)
        await send(b, a)
        await open(a)
      }
      await expectRefusal(a, b, 'passes')
      expect(delivered).toHaveLength(6)
    })

    test("a helper job does not restart its Bot's count", async () => {
      await chain()
      await send(d, helper)
      await open(helper)
      await expectRefusal(helper, e, 'passes')
      await reportTask(userId, teamId, helper, {
        reportId: 'done',
        status: 'done',
        summary: 'Done.',
      })
      await open(helper, systemSender('github', 'GitHub'))
      await deliverTaskReport(reports[0]!)
      await open(d)

      await expectRefusal(d, e, 'passes')
      await send(d, c)
      expect(await usage().countDocuments({ teamId })).toBe(3)
    })

    test("a person's message starts the count again", async () => {
      await chain()
      await open(d, {
        version: 1,
        source: 'nuphos',
        sender: { type: 'user', id: userId, displayName: 'Owner' },
        sentAt: new Date().toISOString(),
        botPass: { passes: 3, waiting: [[e]] },
      })
      expect((await row(d))?.mexericaBotPass).toEqual({ passes: 0, waiting: [[a, b, c]] })
      await send(d, e)
      expect(metadata.get(e)?.botPass?.passes).toBe(1)
    })

    test('resume and product notices keep the pass, steering restarts it, GitHub clears it', async () => {
      await chain()
      metadata.delete(d)
      await open(d, undefined, true)
      await expectRefusal(d, e, 'passes')
      for (const sender of ['nuphos:decision', 'nuphos', 'nuphos:thread-reminder:helper']) {
        await open(d, systemSender(sender, 'Mexerica'))
        await expectRefusal(d, e, 'passes')
      }
      const turnKey = (await row(d))?.claudeCodePreviewContext?.activeTurnKey

      await followSteer(d, turnKey)
      expect((await row(d))?.mexericaBotPass).toEqual({ passes: 0, waiting: [[a, b, c]] })
      await open(d, systemSender('github', 'GitHub'))
      expect((await row(d))?.mexericaBotPass).toBeUndefined()
    })

    test('a failed delivery gives the question back', async () => {
      config.mexericaBotQuestions.perDay = 1
      offline = true
      await expect(send(a, b)).rejects.toMatchObject({
        message: expect.stringContaining('Sign in to AI'),
      })
      offline = false
      await send(a, b)
      await expectRefusal(a, b, 'daily')
      expect((await usage().findOne({ teamId }))?.count).toBe(1)
    })

    test("another person's Bot is refused as unknown without its name", async () => {
      await agentConversations().updateOne(
        { sessionId: b },
        { $set: { userId: new ObjectId().toHexString() } },
      )
      await expectRefusal(a, b, 'unknown')
      expect(JSON.stringify((await view(a)).timelineEvents)).not.toContain('Agent B')
      expect(await usage().countDocuments({ teamId })).toBe(0)
    })

    test('a reserved Bot already out of questions does not ask for permission', async () => {
      await send(a, b)
      await send(a, c)
      await agentConversations().updateOne({ sessionId: a }, { $set: { reservedFromBots: true } })
      const result = await threadShareGate(actor(a), e, 'Can you help?', {
        ask: () => {
          throw new Error('Unexpected approval card')
        },
        language: async () => 'pt-BR',
      })

      expect(result).toHaveProperty('refusal', expect.stringContaining('Question refused (daily):'))
    })

    test('switched off, nothing is counted or refused', async () => {
      config.mexericaBotQuestions.enabled = false
      await chain()
      await send(d, e)
      await send(d, e)
      await send(d, e)
      expect(delivered).toHaveLength(6)
      expect(delivered.every((mark) => !mark.botPass)).toBe(true)
      expect(await usage().countDocuments({ teamId })).toBe(0)
      expect((await view(d)).timelineEvents).toEqual([])
    })
  },
)
