import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import Redis from 'ioredis'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { startTriggerOrConversationTurn } from '@/lib/agent/conversation-turn'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { answerDecision } from '@/lib/agent/decision-answer'
import { authenticateCliToken, cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  drainPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { activeRunKey, activeRunReservationKey } from '@/lib/agent/run-store/shared'
import { dispatchTask } from '@/lib/agent/reminder-task'
import { startQuestionChain } from '@/lib/agent/question-chain-start'
import { attributionHeader, parseMessageMetadata, systemSender } from '@/lib/agent/message-metadata'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { reportTask, taskReports } from '@/lib/agent/task-reports'
import { sendAgentThreadMessage, startThreadTurn } from '@/lib/agent/thread-bridge'
import { lastFailedPrompt, resendFailedPrompt } from '@/lib/claude-code-preview/failed-turn-retry'
import { threadToolModule } from '@/lib/claude-code-preview/preview-tools/threads'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeModels } from '@/lib/test/doubles/runtime-models'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { confirmBotDeletion } from '@/mexerica/bot-deletion/request'
import { botDeletions } from '@/mexerica/bot-deletion/store'
import { followSteer } from '@/mexerica/chrome-extension/request-trace'
import { threadShareGate } from '@/mexerica/reserved-bots/threads'
import { teamRuntimeFallbacks } from '@/models'
import { agent } from '@/routes/agent'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { acceptClientTail } from '@/routes/agent/chat-validate'
import { agentRuns, createAgentRun, registerAgentRun } from '@/routes/agent/run-registry'

import { askBot, planQuestion } from './ask'
import { eraseQuestionStarts, stampBotPass } from './stamp'
import { eraseQuestionUsage, QUESTION_USAGE_COLLECTION } from './usage'

import type { UIMessage } from 'ai'

import type { RefusalReason } from './refusal'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const colleagueId = new ObjectId().toHexString()
const [a, b, c, d, e, helper, plain, berga] = Array.from({ length: 8 }, () =>
  crypto.randomUUID(),
) as [string, string, string, string, string, string, string, string]
const actor = (sessionId: string) => ({ sessionId, userId, teamId, locale: 'pt-BR' })
const owner = { userId, teamId }
const metadata = new Map<string, MessageMetadata>()
const delivered: MessageMetadata[] = []
const simulatedSends = new Set<string>()
const reports: string[] = []
const app = new Hono().route('/agent', agent).onError(errorHandler)
let token: string
let colleagueToken: string
let offline = false
let onDelivery: ((mark: MessageMetadata) => void) | undefined
const original = { ...config.mexericaBotQuestions }
const usage = () =>
  db().collection<{ teamId: string; botId: string; count: number }>(QUESTION_USAGE_COLLECTION)
const row = (sessionId: string) => agentConversations().findOne({ sessionId })
const send = (from: string, to: string) => sendAgentThreadMessage(actor(from), to, 'Can you help?')

useRuntimeModels({ runtimeModelCatalog: async () => ({ models: [] }) })
const useTransfers = useFileTransferService({})
const useRedisClient = useRedis({})
const useChatRuntime = useConversationChatRoute({
  resolveConversationChatRuntime: async () => {
    if (offline) throw new Error('Sign in to AI')

    return { runtime: 'claude-code' }
  },
})

const useDelivery = useConversationTurn({
  startConversationTurn: async (data, target, _text, _source, mark) => {
    if (simulatedSends.has(data.messageId)) return { status: 'queued', run: Promise.resolve() }
    simulatedSends.add(data.messageId)
    delivered.push(mark)
    metadata.set(target.sessionId, mark)
    onDelivery?.(mark)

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

async function openInputs(sessionId: string, messages: Parameters<typeof stampBotPass>[1]) {
  const turnKey = crypto.randomUUID()

  await agentConversations().updateOne(
    { sessionId },
    { $set: { 'claudeCodePreviewContext.activeTurnKey': turnKey } },
  )
  await stampBotPass({ sessionId, teamId, turnKey }, messages)

  return turnKey
}

const openTurn = (sessionId: string, marks: (MessageMetadata | undefined)[]) =>
  openInputs(
    sessionId,
    marks.map((metadata) => ({ id: crypto.randomUUID(), metadata })),
  )
const open = (sessionId: string, mark = metadata.get(sessionId)) => openTurn(sessionId, [mark])
const human = (id: string) => startQuestionChain(systemSender('nuphos', 'App'), id)

async function queueDelivery(target: string) {
  const item = buildPendingUserMessage({
    source: 'agent.thread',
    renderedText: 'Can you help?',
    metadata: metadata.get(target),
  })

  expect(await enqueuePendingUserMessage(userId, target, item)).toBe(true)

  return item.id
}

const input = (metadata?: MessageMetadata): UIMessage => ({
  id: crypto.randomUUID(),
  role: 'user',
  metadata,
  parts: [{ type: 'text', text: 'Continue' }],
})

async function prepare(
  sessionId: string,
  messages: UIMessage[],
  options: Partial<Parameters<typeof preparePreviewTurn>[0]> = {},
) {
  await preparePreviewTurn(
    {
      ...owner,
      sessionId,
      run: createAgentRun(userId, sessionId, crypto.randomUUID()),
      origin: 'user',
      messages,
      firstMessage: '',
      locale: 'pt-BR',
      endpoint: { provider: 'claude-code', url: '', authKey: 'test' },
      ...options,
    },
    crypto.randomUUID(),
  )
}

async function finishOnAnotherProcess(mode: 'restart' | 'replica' | 'replay', replay?: unknown) {
  const result = Bun.spawn(
    [
      process.execPath,
      '--preload',
      './src/test-preload.ts',
      '-e',
      `
    import assert from 'node:assert/strict'
    import { config } from '@/config'
    import { agentConversations } from '@/lib/agent/db/shared'
    import { sendAgentThreadMessage } from '@/lib/agent/thread-bridge'
    import { closeDb, connectDb } from '@/lib/db'
    import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
    import { createAgentRun } from '@/routes/agent/run-registry'

    import { stampBotPass } from '@/mexerica/bot-questions/stamp'

    const [mode, sessionId, targetId, userId, teamId, payload] = process.argv.slice(1)
    config.mexericaBotQuestions.enabled = true
    await connectDb()
    try {
      if (mode === 'restart') {
        await preparePreviewTurn({
          sessionId, userId, teamId, run: createAgentRun(userId, sessionId, crypto.randomUUID()),
          origin: 'user', messages: [], firstMessage: '', locale: 'en', resume: {},
          endpoint: { provider: 'claude-code', url: '', authKey: 'test' },
        }, crypto.randomUUID())
      }
      if (mode === 'replay') {
        const { turnKey, message } = JSON.parse(payload)
        await stampBotPass({ sessionId, teamId, turnKey }, [message])
        const stored = await agentConversations().findOne({ sessionId, teamId })
        assert.deepEqual(stored?.mexericaBotPass, { turnKey, passes: 3, waiting: [] })
      }
      // A replica attaching to the same turn does not send the input a second time.
      await assert.rejects(
        () => sendAgentThreadMessage({ sessionId, userId, teamId, locale: 'en' }, targetId, 'Next?'),
        { code: 'bot_question_passes' },
      )
    } finally {
      await closeDb()
    }
  `,
      mode,
      d,
      mode === 'replay' ? c : e,
      userId,
      teamId,
      JSON.stringify(replay ?? null),
    ],
    { stdout: 'ignore', stderr: 'pipe' },
  )

  const [status, stderr] = await Promise.all([result.exited, new Response(result.stderr).text()])

  expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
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

function detailRequest(sessionId: string, viewerToken = token) {
  return app.request(`/agent/conversations/${sessionId}?teamId=${teamId}&runtimeState=omit`, {
    headers: { Authorization: `Bearer ${viewerToken}` },
  })
}

async function view(sessionId: string, viewerToken = token) {
  const response = await detailRequest(sessionId, viewerToken)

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
        members: [
          { userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: now },
          { userId: new ObjectId(colleagueId), role: 'EDITOR', joinedAt: now },
        ],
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
      await users().insertOne({
        _id: new ObjectId(colleagueId),
        name: 'Colleague',
        username: `colleague-${colleagueId}`,
        email: colleagueId,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      token = await createUserSession(userId)
      colleagueToken = await createUserSession(colleagueId)
    })

    beforeEach(async () => {
      offline = false
      onDelivery = undefined
      simulatedSends.clear()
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
        ...[a, b, c, d, e, helper].map((id) => clearPendingUserMessages(userId, id)),
        eraseQuestionUsage({ teamId }),
        eraseQuestionStarts({ teamId }),
      ])
    })

    afterAll(async () => {
      Object.assign(config.mexericaBotQuestions, original)
      await teams().deleteOne({ _id: new ObjectId(teamId) })
      await users().deleteMany({ _id: { $in: [new ObjectId(userId), new ObjectId(colleagueId)] } })
      await userSessions().deleteMany({ userId: { $in: [userId, colleagueId] } })
      await cliTokens().deleteMany({ userId })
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
        metadata: startQuestionChain(metadata.get(d)!, 'stored-detail'),
        createdAt: now,
        updatedAt: now,
      })
      await agentConversations().updateOne({ sessionId: d }, { $set: { messageCount: 1 } })
      await send(d, c)
      expect(delivered).toHaveLength(4)
      expect(metadata.get(c)?.botPass).toEqual({ passes: 3, waiting: [] })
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
      expect(detail.messages[0]).not.toHaveProperty('metadata.startsQuestionChain')
    })

    test('a three-pass question returning to A keeps its count after A starts another request', async () => {
      await open(a, human('first'))
      await send(a, b)
      await open(b)
      await send(b, c)
      await open(c)
      await open(a, human('second'))
      await send(c, a)
      await open(a)
      await expectRefusal(a, d, 'passes')
      await send(a, c)
      expect(metadata.get(c)?.botPass?.passes).toBe(3)
    })

    test('a new direct question replaces the previous turn at its limit and keeps its pending reply', async () => {
      await open(a, human('first'))
      await chain()
      await expectRefusal(d, e, 'passes')
      await open(a, human('second'))
      await send(a, d)
      await queueDelivery(d)
      const [queued] = await drainPendingUserMessages(userId, d)

      await open(d, queued!.metadata)
      expect((await row(d))?.mexericaBotPass).toMatchObject({
        passes: 1,
        waiting: [
          { asker: a, passes: 1 },
          { asker: c, passes: 3 },
        ],
      })
      await send(d, e)
      expect(metadata.get(e)?.botPass?.passes).toBe(2)
    })

    test('two crossed queues still stop at three, with free replies between questions', async () => {
      config.mexericaBotQuestions.perDay = 100
      await open(a, human('first'))
      await open(b, human('second'))
      const cross = async () => {
        await send(a, b)
        await queueDelivery(b)
        await send(b, a)
        await queueDelivery(a)
        for (const id of [a, b]) {
          const items = await drainPendingUserMessages(userId, id)

          expect(items).toHaveLength(1)
          await open(id, items[0]!.metadata)
        }
      }

      for (const passes of [1, 2, 3]) {
        await cross() // Ask in both directions before either Bot sees a question.
        await cross() // Answer in both directions before either Bot sees the reply.
        expect((await row(a))?.mexericaBotPass?.passes).toBe(passes)
        expect((await row(b))?.mexericaBotPass?.passes).toBe(passes)
      }
      await expectRefusal(a, b, 'passes')
      await expectRefusal(b, a, 'passes')
      expect(delivered).toHaveLength(12)
    })

    test.each([2763, 3999, 182])(
      'four Bots with helpers drain a seeded schedule (%s)',
      async (seed) => {
        config.mexericaBotQuestions.perDay = 100
        const bots = [a, b, c, d]
        const helpers = new Map(bots.map((id) => [id, id === d ? helper : crypto.randomUUID()]))
        const pending = new Map<string, { target: string; depth: number; asker?: string }>()
        let forked = false
        let refunded = false
        let earlyReplies = 0
        let lateReplies = 0
        let replayed = 0
        const choose = (size: number) => {
          seed = (Math.imul(1664525, seed) + 1013904223) >>> 0

          return Math.floor((seed / 2 ** 32) * size)
        }

        await agentConversations().insertMany(
          [a, b, c].map((id) => ({
            ...owner,
            sessionId: helpers.get(id)!,
            title: 'Helper',
            firstMessage: '',
            messageCount: 0,
            createdAt: new Date(),
            lastActiveAt: new Date(),
            parentSessionId: id,
          })),
        )

        const emit = async (
          from: string,
          to: string,
          depth: number,
          reply: boolean,
          askingBot = from,
        ) => {
          const next = reply ? depth : depth + 1

          if (next > 3) {
            await expectRefusal(from, to, 'passes')

            return
          }

          const key = crypto.randomUUID()
          const first = await sendAgentThreadMessage(
            actor(from),
            to,
            'Can you help?',
            undefined,
            key,
          )
          const replay = await sendAgentThreadMessage(
            actor(from),
            to,
            'Can you help?',
            undefined,
            key,
          )

          expect(replay.messageId).toBe(first.messageId)
          expect(metadata.get(to)?.botPass).toMatchObject({
            passes: next,
            waiting: reply ? [] : [{ asker: askingBot, conversationId: from, passes: next }],
          })
          pending.set(await queueDelivery(to), {
            target: to,
            depth: next,
            ...(reply ? {} : { asker: from }),
          })
        }

        await open(a, human('first'))
        await open(b, human('second'))
        await emit(a, b, 0, false)
        await emit(b, a, 0, false)
        // Two paths of three questions, plus two extra questions and one helper at the fork.
        while (pending.size && delivered.length <= 30) {
          const targets = [...new Set([...pending.values()].map(({ target }) => target))]
          const target = targets[choose(targets.length)]!
          const batch = await drainPendingUserMessages(userId, target)
          const events = batch.map(({ id }) => pending.get(id)!)
          const depth = Math.max(...events.map((event) => event.depth))
          const askers = events.flatMap(({ asker }) => asker ?? [])

          if (choose(2) === 0) askers.reverse()

          for (const item of batch) pending.delete(item.id)
          await openInputs(target, batch)

          if (!askers.length) continue
          if (askers.length >= 3 && !refunded) {
            refunded = true
            const failure = new Error('Delivery failed')
            const before = (await row(target))?.mexericaBotPass?.waiting ?? []

            await expect(
              askBot(actor(target), askers[0]!, () => Promise.reject(failure)),
            ).rejects.toBe(failure)
            const after = (await row(target))?.mexericaBotPass?.waiting

            expect(after).toHaveLength(before.length)
            expect(after).toEqual(expect.arrayContaining(before))
          }
          const child = helpers.get(target)!
          const early = earlyReplies === 0 || (lateReplies > 0 && choose(2) === 0)

          await send(target, child)
          expect(metadata.get(child)?.botPass).toEqual({ passes: depth, waiting: [] })
          await open(child)

          if (early) {
            earlyReplies += askers.length
            await Promise.all(askers.map((asker) => emit(target, asker, depth, true)))
          }
          await reportTask(userId, teamId, child, {
            reportId: crypto.randomUUID(),
            status: 'done',
            summary: 'Done.',
          })
          await deliverTaskReport(reports.at(-1)!)
          expect(metadata.get(target)?.botPass).toEqual({ passes: depth, waiting: [] })
          const turnKey = await open(target)

          if (!early) {
            lateReplies += askers.length
            await Promise.all(askers.map((asker) => emit(target, asker, depth, true)))
          }
          await stampBotPass({ sessionId: target, teamId, turnKey }, [...batch, ...batch])
          replayed += batch.length * 2
          expect((await row(target))?.mexericaBotPass).toMatchObject({ passes: depth, waiting: [] })
          const others = bots.filter((id) => id !== target)
          const recipient = others[choose(others.length)]!

          if (depth === 2 && !forked) {
            forked = true
            const nested = crypto.randomUUID()
            const now = new Date()

            await agentConversations().insertOne({
              ...owner,
              sessionId: nested,
              title: 'Helper',
              parentSessionId: child,
              firstMessage: '',
              messageCount: 0,
              createdAt: now,
              lastActiveAt: now,
            })
            await send(child, nested)
            await open(nested)
            await emit(child, recipient, depth, false, target)
            await emit(nested, recipient, depth, false, target)
            await emit(child, recipient, depth, false, target)
          } else await emit(target, recipient, depth, false)
        }
        expect(pending.size).toBe(0)
        expect(forked).toBe(true)
        expect(refunded).toBe(true)
        expect(delivered.length).toBeLessThanOrEqual(30)
        expect(delivered.some((mark) => mark.botPass?.passes === 3)).toBe(true)
        expect(earlyReplies).toBeGreaterThan(0)
        expect(lateReplies).toBeGreaterThan(0)
        expect(replayed).toBeGreaterThanOrEqual(4)
      },
      60_000,
    )

    test('additional messages and repeated receipts on the same turn only raise its agent count', async () => {
      const request = human('first')

      await open(a, request)
      await send(a, d)
      const firstPass = metadata.get(d)!

      await chain()
      const lastPass = metadata.get(d)!
      const fresh = human('third')
      const turnKey = await openTurn(d, [fresh, firstPass])
      const stamp = (message: UIMessage) =>
        stampBotPass({ sessionId: d, teamId, turnKey }, [message])
      const first = input(firstPass)
      const last = input(lastPass)

      await Promise.all([stamp(last), stamp(first)])
      await stamp(first)
      await stamp(input(fresh))
      await finishOnAnotherProcess('replica')
      await expectRefusal(d, e, 'passes')
      await open(d, firstPass)
      await send(d, e)
      expect(metadata.get(e)?.botPass?.passes).toBe(2)
    })

    const attachmentParts: [string, UIMessage['parts'][number]][] = [
      ['PDF', { type: 'file', mediaType: 'application/pdf', url: 'data:,' }],
      ['image', { type: 'file', mediaType: 'image/png', url: 'data:,' }],
      [
        'transfer',
        {
          type: 'data-attachment',
          data: { type: 'transfer-upload', groupId: new ObjectId().toHexString(), status: 'ready' },
        },
      ],
    ]

    test.each(attachmentParts)(
      'a signed-in app send with only a %s attachment starts a chain',
      async (_name, attachment) => {
        useTransfers({ resolveDownloads: async () => ({ files: [] }) })
        await chain()
        const message = input()

        message.parts = [attachment]
        const accepted = await acceptClientTail(
          { id: d, messages: [message] },
          d,
          userId,
          await row(d),
          userId,
          undefined,
          undefined,
          teamId,
          true,
        )

        await prepare(d, accepted, { humanTurn: true, signedIn: true })
        await send(d, e)
        expect(metadata.get(e)?.botPass?.passes).toBe(1)
      },
    )

    async function withFallback(check: () => Promise<void>) {
      const { nodeEnv } = config
      const preview = { ...config.claudeCodePreview }
      const current = 'offline-runtime'
      const backup = 'development-claude-code'
      const team = new ObjectId(teamId)

      config.nodeEnv = 'development'
      config.claudeCodePreview.developmentRuntimeEndpoint = {
        url: '',
        authKey: 'test',
      }
      useChatRuntime({
        resolveConversationChatRuntime: async (_teamId, target) => {
          if (target?.runtimeId === current)
            throw new AppError(409, 'runtime_offline', 'Computer is offline')

          return { runtime: 'claude-code' }
        },
      })
      try {
        await agentConversations().updateOne(
          { sessionId: b },
          {
            $set: { runtimeId: current, agentRuntime: 'claude-code' },
          },
        )
        await teamRuntimeFallbacks().insertOne({
          _id: new ObjectId(),
          teamId: team,
          runtimeId: current,
          fallbackRuntimeId: backup,
          updatedAt: new Date(),
          updatedBy: userId,
        })
        await check()
      } finally {
        config.nodeEnv = nodeEnv
        Object.assign(config.claudeCodePreview, preview)
        await teamRuntimeFallbacks().deleteMany({ teamId: team })
      }
    }

    test('approval checks the available fallback without moving or sending to the Bot', async () => {
      await withFallback(async () => {
        const before = await row(b)

        await planQuestion(actor(a), b)
        expect(await row(b)).toEqual(before)
        expect(delivered).toHaveLength(0)
        expect(await usage().countDocuments({ teamId })).toBe(0)

        await send(a, b)
        expect((await row(b))?.runtimeId).toBe('development-claude-code')
        expect(delivered).toHaveLength(1)
      })
    })

    test.skipIf(!process.env.TEST_REDIS_URL)(
      'a reservation held by another replica blocks approval without changing the Redis lease',
      async () => {
        const client = new Redis(process.env.TEST_REDIS_URL!)
        const key = activeRunReservationKey(userId, b)
        const guard = activeRunKey(userId, b)

        useRedisClient({
          redisEnabled: () => true,
          withRedis: async (op) => op(client),
        })
        try {
          await withFallback(async () => {
            await agentConversations().updateOne(
              { sessionId: a },
              { $set: { reservedFromBots: true } },
            )
            await client.set(key, 'another-replica', 'EX', 15)
            const ends = await client.pexpiretime(key)
            const before = await row(b)
            const result = await threadShareGate(actor(a), b, 'Can you help?', {
              ask: () => {
                throw new Error('Unexpected approval card')
              },
              language: async () => 'pt-BR',
            })

            expect(result).toHaveProperty(
              'refusal',
              expect.stringContaining('Question refused (unavailable):'),
            )
            expect(await client.get(key)).toBe('another-replica')
            expect(await client.pexpiretime(key)).toBe(ends)
            expect(await row(b)).toEqual(before)
            expect(delivered).toHaveLength(0)

            // A preview can recognise an abandoned run without sweeping its guard.
            await client.del(key)
            await client.hset(guard, 'streamId', 'abandoned')
            await client.expire(guard, 30)
            const guardEnds = await client.pexpiretime(guard)

            await planQuestion(actor(a), b)
            expect(await client.hget(guard, 'streamId')).toBe('abandoned')
            expect(await client.pexpiretime(guard)).toBe(guardEnds)
            expect(await client.exists(key)).toBe(0)
          })
        } finally {
          await client.del(key, guard)
          client.disconnect()
          useRedisClient()
        }
      },
    )

    test('the client queue never serializes the stored chain metadata', async () => {
      await chain()
      const entry = buildPendingUserMessage({
        renderedText: 'Can you help?',
        source: 'agent.thread',
        metadata: startQuestionChain(metadata.get(d)!, 'stored-queue'),
      })

      await enqueuePendingUserMessage(userId, d, entry)
      expect(entry.metadata?.botPass?.passes).toBe(3)
      const response = await app.request(`/agent/conversations/${d}/queue?teamId=${teamId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      expect(response.status).toBe(200)
      const queue = await response.json()

      expect(queue).toHaveProperty('messages.0.metadata.source', 'agent.thread')
      expect(queue).not.toHaveProperty('messages.0.metadata.botPass')
      expect(queue).not.toHaveProperty('messages.0.metadata.startsQuestionChain')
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

    test('Berga delegates normally without changing an existing question chain', async () => {
      await chain()
      await startThreadTurn({
        ...actor(berga),
        targetSessionId: d,
        messageId: crypto.randomUUID(),
        prompt: 'New work',
        askedFrom: { sessionId: berga, at: new Date().toISOString() },
      })

      expect(metadata.get(d)).not.toHaveProperty('botPass')
      await prepare(d, [input(metadata.get(d))])
      expect(await usage().countDocuments({ teamId })).toBe(3)
      await expectRefusal(d, e, 'passes')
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

    test.each([true, false])(
      'a helper report preserves only the parent’s unused reply (early reply: %s)',
      async (early) => {
        await chain()
        await send(d, helper)
        await open(helper)
        if (early) await send(d, c)
        await reportTask(userId, teamId, helper, {
          reportId: 'done',
          status: 'done',
          summary: 'Done.',
        })
        await deliverTaskReport(reports[0]!)
        await open(d)

        if (!early) await send(d, c)
        await expectRefusal(d, c, 'passes')
        await expectRefusal(helper, c, 'passes')
        expect(await usage().countDocuments({ teamId })).toBe(3)
      },
    )

    test('a helper pays for a direct question and the parent can still answer after its report', async () => {
      await send(a, d)
      await open(d)
      await send(d, helper)
      await open(helper)
      await send(helper, a)
      expect(metadata.get(a)?.botPass).toMatchObject({
        passes: 2,
        waiting: [{ asker: d, conversationId: helper, passes: 2 }],
      })
      await reportTask(userId, teamId, helper, {
        reportId: 'done',
        status: 'done',
        summary: 'Done.',
      })
      const reportId = reports[0]!

      // A report saved before the change may still contain an old copy.
      await taskReports().updateOne(
        { _id: reportId },
        { $set: { botPass: { passes: 1, waiting: [[a]] } } },
      )
      await deliverTaskReport(reportId)
      expect(metadata.get(d)?.botPass).toEqual({ passes: 1, waiting: [] })
      await open(d)
      await send(d, a)
      expect(metadata.get(a)?.botPass).toEqual({ passes: 1, waiting: [] })
      expect(await usage().findOne({ teamId, botId: d })).toHaveProperty('count', 1)
    })

    async function sendTwoQuestions(helpers: boolean) {
      await send(a, b)
      await open(b)
      await send(b, c)
      await open(c)
      const askers = helpers ? [crypto.randomUUID(), crypto.randomUUID()] : [c, c]

      for (const asker of helpers ? askers : []) {
        const now = new Date()

        await agentConversations().insertOne({
          ...owner,
          sessionId: asker,
          title: 'Helper',
          parentSessionId: c,
          firstMessage: '',
          messageCount: 0,
          createdAt: now,
          lastActiveAt: now,
        })
        await send(c, asker)
        await open(asker)
      }

      const marks = []

      for (const asker of askers) {
        await send(asker, d)
        marks.push(metadata.get(d))
      }
      await openTurn(d, marks)

      return askers as [string, string]
    }

    test.each([
      [true, false],
      [true, true],
      [false, false],
      [false, true],
    ])(
      'each question at three gets a free reply (helpers: %s, concurrent: %s)',
      async (helpers, concurrent) => {
        const [first, second] = await sendTwoQuestions(helpers)

        if (concurrent) await Promise.all([send(d, first), send(d, second)])
        else {
          await send(d, second)
          expect((await row(d))?.mexericaBotPass?.waiting).toHaveLength(1)
          await send(d, first)
        }
        await expectRefusal(d, first, 'passes')
        expect(await usage().findOne({ teamId, botId: d })).toBeNull()
      },
    )

    test('a reply to the parent uses the oldest question when no question came from the parent', async () => {
      const [, second] = await sendTwoQuestions(true)
      const waiting = (await row(d))?.mexericaBotPass?.waiting ?? []

      await send(d, c)
      expect((await row(d))?.mexericaBotPass?.waiting).toEqual([waiting[1]!])
      await send(d, second)
      await expectRefusal(d, c, 'passes')
    })

    test('a failed reply restores just the question it reserved', async () => {
      const [first, second] = await sendTwoQuestions(true)
      const failed = new Error('Delivery failed')
      const waiting = (await row(d))?.mexericaBotPass?.waiting ?? []

      expect(waiting).toHaveLength(2)
      await expect(
        askBot(actor(d), second, async () => {
          expect((await row(d))?.mexericaBotPass?.waiting).toEqual([waiting[0]!])
          await send(d, first)
          throw failed
        }),
      ).rejects.toBe(failed)
      expect((await row(d))?.mexericaBotPass?.waiting).toEqual([waiting[1]!])
      await send(d, second)
      await expectRefusal(d, first, 'passes')
    })

    test('retrying one send with the same key does not add or restore another free reply', async () => {
      await chain()
      const requestId = crypto.randomUUID()
      const tools = threadToolModule({ publish: () => Promise.resolve() }).handlers(actor(c))
      const retry = async () => {
        const result = await tools.send_message_to_thread!({
          label: 'Ask',
          threadId: d,
          prompt: 'One question',
          requestId,
        })
        const receipt = result.structuredContent as { messageId: string }

        expect(receipt.messageId).toEqual(expect.any(String))

        return receipt
      }

      config.mexericaBotQuestions.perDay = 100
      const first = await retry()
      const original = metadata.get(d)!
      const replay = await retry()

      expect(replay.messageId).toBe(first.messageId)
      const turnKey = await openInputs(d, [
        { id: first.messageId, metadata: original },
        { id: replay.messageId, metadata: metadata.get(d) },
      ])

      expect((await row(d))?.mexericaBotPass?.waiting).toHaveLength(2)
      await send(d, c)
      await send(d, c)
      await stampBotPass({ sessionId: d, teamId, turnKey }, [
        { id: crypto.randomUUID(), metadata: original },
      ])
      await expectRefusal(d, c, 'passes')
    })

    function keyedTool(from: string, to: string, requestId = crypto.randomUUID()) {
      const tools = threadToolModule({ publish: () => Promise.resolve() }).handlers(actor(from))

      return () =>
        tools.send_message_to_thread!({
          label: 'Ask',
          threadId: to,
          prompt: 'One keyed message',
          requestId,
        })
    }

    async function withBusyTargets(targets: string[], body: () => Promise<void>) {
      const redisWasEnabled = config.redis.enabled
      const client = process.env.TEST_REDIS_URL ? new Redis(process.env.TEST_REDIS_URL) : undefined

      if (client) {
        config.redis.enabled = true
        useRedisClient({ redisEnabled: () => true, withRedis: async (op) => op(client) })
      }
      const runs = targets.map((id) => createAgentRun(userId, id, crypto.randomUUID()))

      for (const run of runs) registerAgentRun(run)
      useDelivery({ startConversationTurn: startTriggerOrConversationTurn })
      try {
        await body()
      } finally {
        for (const run of runs) {
          run.done = true
          run.releaseOwnership()
          agentRuns.delete(run.key)
        }
        await Promise.all(targets.map((id) => clearPendingUserMessages(userId, id)))
        config.redis.enabled = redisWasEnabled
        client?.disconnect()
        useRedisClient()
        useDelivery()
      }
    }

    test('retrying the first keyed reply leaves the second free reply intact', async () => {
      await sendTwoQuestions(false)
      await withBusyTargets([c], async () => {
        const first = keyedTool(d, c)

        expect(await first()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect(await first()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect((await row(d))?.mexericaBotPass?.waiting).toHaveLength(1)
        expect(await keyedTool(d, c)()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect(await first()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect(await keyedTool(d, c)()).toMatchObject({ isError: true })
        expect(await drainPendingUserMessages(userId, c)).toHaveLength(2)
      })
    })

    test('retrying a keyed question at the daily limit charges once and can target another Agent', async () => {
      config.mexericaBotQuestions.perDay = 1
      const key = crypto.randomUUID()

      await withBusyTargets([b, c], async () => {
        const first = keyedTool(a, b, key)

        expect(await first()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect(await first()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
        config.mexericaBotQuestions.perDay = 2
        expect(await keyedTool(a, c, key)()).toMatchObject({
          structuredContent: { status: 'queued' },
        })
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 2)
        expect(await drainPendingUserMessages(userId, b)).toHaveLength(1)
        expect(await drainPendingUserMessages(userId, c)).toHaveLength(1)
      })
    })

    test('simultaneous attempts with one key charge once and park one message', async () => {
      await withBusyTargets([b], async () => {
        const send = keyedTool(a, b)
        const results = await Promise.all([send(), send()])

        expect(results.map(({ structuredContent }) => structuredContent)).toEqual([
          expect.objectContaining({ status: 'queued' }),
          expect.objectContaining({ status: 'queued' }),
        ])
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
        expect(await drainPendingUserMessages(userId, b)).toHaveLength(1)
      })
    })

    test.each(['question', 'reply'])(
      'a definitive keyed %s failure refunds, and the same key can retry',
      async (kind) => {
        const reply = kind === 'reply'

        if (reply) await chain()
        const from = reply ? d : a
        const to = reply ? c : b

        await withBusyTargets([to], async () => {
          const send = keyedTool(from, to)

          offline = true
          expect(await send()).toMatchObject({ isError: true })
          if (reply) expect((await row(from))?.mexericaBotPass?.waiting).toHaveLength(1)
          else expect(await usage().findOne({ teamId, botId: from })).toHaveProperty('count', 0)
          offline = false
          expect(await send()).toMatchObject({ structuredContent: { status: 'queued' } })
          expect(await send()).toMatchObject({ structuredContent: { status: 'queued' } })
          expect(await drainPendingUserMessages(userId, to)).toHaveLength(1)
        })
      },
    )

    test('an error after the queue accepted a keyed message keeps the debit and the delivery', async () => {
      config.mexericaBotQuestions.perDay = 1
      await withBusyTargets([b], async () => {
        const send = keyedTool(a, b)

        useDelivery({
          startConversationTurn: async (...args) => {
            await startTriggerOrConversationTurn(...args)
            throw new Error('The queue result was lost')
          },
        })
        expect(await send()).toMatchObject({ isError: true })
        expect(await send()).toMatchObject({ structuredContent: { status: 'queued' } })
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
        expect(await drainPendingUserMessages(userId, b)).toHaveLength(1)
      })
    })

    test('a new process can retry after the debit committed but the sender stopped before delivery', async () => {
      config.mexericaBotQuestions.perDay = 1
      const key = crypto.randomUUID()

      await withBusyTargets([b], async () => {
        const child = Bun.spawn(
          [
            process.execPath,
            '--preload',
            './src/test-preload.ts',
            '-e',
            `
            import { config } from '@/config'
            import { keyedThreadMessageId } from '@/lib/agent/thread-bridge'
            import { connectDb } from '@/lib/db'
            import { askBot } from '@/mexerica/bot-questions/ask'

            const [userId, teamId, sessionId, target, key] = process.argv.slice(1)
            const actor = { userId, teamId, sessionId, locale: 'en' }

            await connectDb()
            config.mexericaBotQuestions.enabled = true
            config.mexericaBotQuestions.perDay = 1
            await askBot(actor, target, () => process.exit(75), undefined, keyedThreadMessageId(actor, target, key), true)
          `,
            userId,
            teamId,
            a,
            b,
            key,
          ],
          { stdout: 'ignore', stderr: 'pipe' },
        )
        const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])

        expect({ exit, stderr }).toEqual({ exit: 75, stderr: '' })
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
        expect(await drainPendingUserMessages(userId, b)).toEqual([])
        expect(await keyedTool(a, b, key)()).toMatchObject({
          structuredContent: { status: 'queued' },
        })
        expect(await drainPendingUserMessages(userId, b)).toHaveLength(1)
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
      })
    })

    test('a keyed retry at quota still goes through the reserved Agent approval', async () => {
      config.mexericaBotQuestions.perDay = 1
      const key = crypto.randomUUID()
      const text = 'One keyed message'
      const ask = spyOn({ approve: () => Promise.resolve('approved' as const) }, 'approve')
      const deps = { ask, language: () => Promise.resolve('en' as const) }

      await agentConversations().updateOne({ sessionId: a }, { $set: { reservedFromBots: true } })
      await withBusyTargets([b], async () => {
        expect(await threadShareGate(actor(a), b, text, deps, key)).toEqual({ approved: true })
        await sendAgentThreadMessage(actor(a), b, text, true, key)
        expect(await threadShareGate(actor(a), b, text, deps, key)).toEqual({ approved: true })
        expect(ask).toHaveBeenCalledTimes(2)
        await sendAgentThreadMessage(actor(a), b, text, true, key)
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
        expect(await drainPendingUserMessages(userId, b)).toHaveLength(1)
      })
    })

    test('a duplicate of an accepted send still checks access and never refunds it', async () => {
      await withBusyTargets([b], async () => {
        const send = keyedTool(a, b)

        expect(await send()).toMatchObject({ structuredContent: { status: 'queued' } })
        offline = true
        expect(await send()).toMatchObject({ structuredContent: { status: 'queued' } })
        offline = false
        await agentConversations().updateOne({ sessionId: b }, { $set: { userId: colleagueId } })
        expect(await send()).toMatchObject({ isError: true })
        expect(await usage().findOne({ teamId, botId: a })).toHaveProperty('count', 1)
        expect(await drainPendingUserMessages(userId, b)).toHaveLength(1)
      })
    })

    test('replaying a question on the same turn on another replica cannot restore a spent reply', async () => {
      await chain()
      const mark = metadata.get(d)!
      const message = { id: await queueDelivery(d), metadata: mark }
      const turnKey = await openInputs(d, [message])

      await send(d, c)
      await finishOnAnotherProcess('replay', { turnKey, message })
      expect((await row(d))?.mexericaBotPass).toMatchObject({ passes: 3, waiting: [] })
    })

    test('an answer to a forwarded question cannot restore an earlier spent reply', async () => {
      await send(a, b)
      await open(b)
      await send(b, c)
      await open(c)
      await send(b, a)
      await send(c, b)
      await open(b)
      await send(b, a)
      expect(metadata.get(a)?.botPass?.passes).toBe(3)
    })

    test('a late free reply carries at least the pass count of the question it answers', async () => {
      await chain()
      await send(a, d)
      await open(d)
      await send(d, c)
      expect(metadata.get(c)?.botPass?.passes).toBe(3)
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

    test('only a fresh signed-in composer message can restart the count after CLI input', async () => {
      await chain()
      const cli = await mintCliToken({ userId, name: 'CLI', kind: 'personal' })
      const authenticated = await authenticateCliToken(cli.token)

      expect(authenticated?.cliToken.id).toBe(cli.principal.id)
      const message = (id: string): UIMessage => ({
        id,
        role: 'user',
        parts: [{ type: 'text', text: 'Continue the work' }],
        metadata: { startsQuestionChain: ['a'.repeat(64)], botPass: { passes: 0, waiting: [[e]] } },
      })
      const untrusted = await acceptClientTail(
        { id: d, messages: [message('cli')] },
        d,
        userId,
        await row(d),
        userId,
        undefined,
        authenticated?.cliToken,
        teamId,
      )

      expect(untrusted[0]?.metadata).not.toHaveProperty('startsQuestionChain')
      await prepare(d, untrusted, { humanTurn: true })
      await expectRefusal(d, e, 'passes')
      const signed = await acceptClientTail(
        { id: d, messages: [message('app')] },
        d,
        userId,
        await row(d),
        userId,
        undefined,
        undefined,
        teamId,
        true,
      )

      expect(signed[0]?.metadata).toHaveProperty('startsQuestionChain', [expect.any(String)])
      expect(signed[0]?.metadata).not.toHaveProperty('botPass')
      await prepare(d, signed, { humanTurn: true, signedIn: true })
      expect((await row(d))?.mexericaBotPass).toMatchObject({
        passes: 0,
        turnKey: expect.any(String),
        waiting: [{ asker: c, passes: 3 }],
      })
      await send(d, e)
      expect(metadata.get(e)?.botPass?.passes).toBe(1)
    })

    test('a continuation ignores historical human proof and still refuses the fourth pass', async () => {
      await chain()
      await prepare(
        d,
        [
          input({
            version: 1,
            source: 'nuphos',
            sender: { type: 'user', id: userId, displayName: 'Owner' },
            startsQuestionChain: ['b'.repeat(64)],
            sentAt: new Date().toISOString(),
          }),
        ],
        { resume: {}, humanTurn: true, signedIn: true },
      )
      await expectRefusal(d, e, 'passes')
    })

    test('a scheduled reminder wakes the turn and still refuses the fourth pass', async () => {
      await chain()
      const now = new Date()

      metadata.delete(d)
      await dispatchTask(
        {
          ...owner,
          sessionId: d,
          _id: new ObjectId(),
          kind: 'alarm',
          text: 'Check the work',
          status: 'pending',
          attempts: 0,
          dueAt: now,
          timeZone: 'UTC',
          nextAttemptAt: now,
          createdAt: now,
        },
        now,
      )
      expect(metadata.get(d)?.sender.id).toStartWith('scheduled-work:')
      await prepare(d, [input(metadata.get(d))], {
        origin: 'trigger',
        turnSource: 'agent.resource',
      })
      await expectRefusal(d, e, 'passes')
    })

    test('answering a decision wakes the Agent and still refuses the fourth pass', async () => {
      await chain()
      const id = crypto.randomUUID()

      await agentConversations().updateOne(
        { sessionId: d },
        {
          $set: {
            inputRequests: [
              {
                id,
                question: 'Which page?',
                category: 'preference',
                status: 'open',
                askedAt: new Date(),
              },
            ],
          },
        },
      )
      metadata.delete(d)
      await answerDecision({
        conversation: (await row(d))!,
        requestId: id,
        answer: { text: 'The first' },
        actor: { id: userId, displayName: 'Owner' },
        teamId,
      })
      expect(metadata.get(d)?.sender.id).toBe('nuphos:decision')
      await prepare(d, [input(metadata.get(d))], {
        origin: 'trigger',
        turnSource: 'agent.resource',
      })
      await expectRefusal(d, e, 'passes')
    })

    test('a new backend process resumes after a restart and still refuses the fourth pass', async () => {
      await chain()
      await finishOnAnotherProcess('restart')
      await expectRefusal(d, e, 'passes')
    })

    test('a second backend replica reads the shared run state and refuses the fourth pass', async () => {
      await chain()
      await finishOnAnotherProcess('replica')
      await expectRefusal(d, e, 'passes')
    })

    test.each([[false], [true]] as const)(
      'retrying the stored prompt still refuses the fourth pass (marked: %s)',
      async (marked) => {
        await chain()
        const accepted = marked
          ? startQuestionChain(
              {
                version: 1,
                sender: { type: 'user', id: userId, displayName: 'Owner' },
                source: 'nuphos',
                sentAt: new Date().toISOString(),
              },
              'original-request',
            )
          : metadata.get(d)!

        if (marked) {
          await prepare(d, [input(accepted)])
          await agentConversations().updateOne(
            { sessionId: d },
            { $set: { mexericaBotPass: { passes: 3, waiting: [] } } },
          )
        }
        const now = new Date()

        await agentMessages().insertMany([
          {
            sessionId: d,
            userId,
            messageId: 'failed-prompt',
            index: 0,
            role: 'user',
            parts: [{ type: 'text', text: 'Can you help?' }],
            metadata: accepted,
            createdAt: now,
            updatedAt: now,
          },
          {
            sessionId: d,
            userId,
            messageId: 'interruption',
            index: 1,
            role: 'assistant',
            parts: [{ type: 'turn-interrupted', cause: 'runtime_offline' }],
            createdAt: now,
            updatedAt: now,
          },
        ])
        const retry = await lastFailedPrompt(d, userId)

        expect(retry?.metadata).toEqual(accepted)
        metadata.delete(d)
        const delivered = Promise.withResolvers<MessageMetadata>()

        onDelivery = delivered.resolve
        resendFailedPrompt(d, retry!)
        const replay = await delivered.promise

        expect(replay.startsQuestionChain).toEqual(accepted.startsQuestionChain)
        await prepare(d, [input(replay)])
        await expectRefusal(d, e, 'passes')
      },
    )

    test('Chrome tracing cannot reset a chain, and an accepted steer applies its mark only once', async () => {
      await chain()
      const turnKey = (await row(d))!.claudeCodePreviewContext!.activeTurnKey!

      await followSteer(d, turnKey)
      await expectRefusal(d, e, 'passes')
      const steer = input(startQuestionChain(systemSender('nuphos', 'App'), 'steer'))

      await stampBotPass({ sessionId: d, teamId, turnKey }, [steer])
      expect((await row(d))?.mexericaBotPass).toMatchObject({
        passes: 0,
        turnKey: expect.any(String),
        waiting: [{ asker: c, passes: 3 }],
      })
      await agentConversations().updateOne(
        { sessionId: d },
        { $set: { mexericaBotPass: { passes: 3, waiting: [] } } },
      )
      await stampBotPass({ sessionId: d, teamId, turnKey }, [steer])
      await expectRefusal(d, e, 'passes')
    })

    test('a fresh request batched with an Agent question can still answer but uses the higher count', async () => {
      await chain()
      const automation = startQuestionChain(systemSender('trigger:example', 'Automation'), 'fire')

      await prepare(d, [input(metadata.get(d)), input(automation)])
      expect((await row(d))?.mexericaBotPass).toMatchObject({
        passes: 3,
        turnKey: expect.any(String),
        waiting: [{ asker: c, passes: 3 }],
      })
      await expectRefusal(d, e, 'passes')
      await send(d, c)
      expect(await usage().countDocuments({ teamId })).toBe(3)
    })

    test.each(['direct', 'queued'])(
      'a %s request keeps one reply available after the daily allowance is exhausted',
      async (delivery) => {
        await send(d, e)
        await send(d, e)
        await chain()
        const request = input()

        request.parts = [{ type: 'text', text: 'Reply to C' }]
        const accepted = await acceptClientTail(
          { id: d, messages: [request] },
          d,
          userId,
          await row(d),
          userId,
          undefined,
          undefined,
          teamId,
          true,
        )

        if (delivery === 'queued') {
          const entry = buildPendingUserMessage({
            source: 'app',
            renderedText: 'Reply to C',
            metadata: parseMessageMetadata(accepted[0]?.metadata),
          })

          expect(await enqueuePendingUserMessage(userId, d, entry)).toBe(true)
          const [queued] = await drainPendingUserMessages(userId, d)

          await prepare(d, [input(queued?.metadata)])
        } else await prepare(d, accepted)

        expect((await row(d))?.mexericaBotPass).toMatchObject({
          passes: 0,
          turnKey: expect.any(String),
          waiting: [{ asker: c, passes: 3 }],
        })
        await expectRefusal(d, e, 'daily')
        offline = true
        await expectRefusal(d, c, 'unavailable')
        offline = false
        expect((await row(d))?.mexericaBotPass?.waiting).toMatchObject([{ asker: c, passes: 3 }])
        const results = await Promise.allSettled([send(d, c), send(d, c)])

        expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
        expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
          reason: { code: 'bot_question_daily' },
        })
        expect(metadata.get(c)?.botPass).toEqual({ passes: 3, waiting: [] })
        expect((await row(d))?.mexericaBotPass?.waiting).toEqual([])
        await expectRefusal(d, c, 'daily')
        expect(await usage().findOne({ teamId, botId: d })).toHaveProperty('count', 2)
      },
    )

    test.each(['cleared', 'replaced'])(
      'a failed reply goes back to the conversation after a new turn has %s its pass',
      async (change) => {
        await chain()
        const nextTurn = crypto.randomUUID()
        const failed = new Error('Delivery failed')
        const replacement = { passes: 1, waiting: [[e]] }

        await expect(
          askBot(actor(d), c, async () => {
            expect((await row(d))?.mexericaBotPass?.waiting).toEqual([])
            await agentConversations().updateOne(
              { sessionId: d },
              {
                $set: {
                  'claudeCodePreviewContext.activeTurnKey': nextTurn,
                  ...(change === 'replaced' ? { mexericaBotPass: replacement } : {}),
                },
                ...(change === 'cleared' ? { $unset: { mexericaBotPass: '' } } : {}),
              },
            )
            throw failed
          }),
        ).rejects.toBe(failed)
        const conversation = await row(d)

        expect(conversation?.claudeCodePreviewContext?.activeTurnKey).toBe(nextTurn)
        expect(conversation?.mexericaBotPass).toMatchObject({
          passes: change === 'replaced' ? 1 : 3,
          waiting:
            change === 'replaced' ? [{ asker: c, passes: 3 }, [e]] : [{ asker: c, passes: 3 }],
        })
        await send(d, c)
        expect(await usage().countDocuments({ teamId, botId: d })).toBe(0)
      },
    )

    test('reply reservation stops after five conflicts and leaves the reply and quota available', async () => {
      await chain()
      let attempts = 0
      const conflict = spyOn(Collection.prototype, 'updateOne').mockImplementation(
        async (_filter, update) => {
          expect(update).toMatchObject({
            $pullAll: { 'mexericaBotPass.waiting': [{ asker: c, passes: 3 }] },
          })
          if (++attempts > 5) throw new Error('Reply reservation ran too many times')

          return {
            acknowledged: true,
            matchedCount: 0,
            modifiedCount: 0,
            upsertedCount: 0,
            upsertedId: null,
          }
        },
      )

      try {
        await expect(send(d, c)).rejects.toMatchObject({
          code: 'thread_send_conflict',
          status: 409,
        })
      } finally {
        conflict.mockRestore()
      }
      expect(attempts).toBe(5)
      expect(delivered).toHaveLength(3)
      expect(await usage().countDocuments({ teamId, botId: d })).toBe(0)
      expect((await row(d))?.mexericaBotPass).toMatchObject({
        passes: 3,
        waiting: [{ asker: c, passes: 3 }],
      })
      await send(d, c)
      expect(delivered).toHaveLength(4)
      expect(await usage().countDocuments({ teamId, botId: d })).toBe(0)
    })

    test('a new request keeps the previous waiting stacks within the twenty-stack cap', async () => {
      await chain()
      const waiting = [[a, b, c], ...Array.from({ length: 19 }, () => [crypto.randomUUID()])]

      await agentConversations().updateOne(
        { sessionId: d },
        { $set: { 'mexericaBotPass.waiting': waiting } },
      )
      const incoming = { ...metadata.get(d)!, botPass: { passes: 3, waiting: [[e]] } }
      const automation = startQuestionChain(systemSender('trigger:example', 'Automation'), 'fire')

      await prepare(d, [input(incoming), input(automation)])
      expect((await row(d))?.mexericaBotPass).toMatchObject({
        passes: 3,
        turnKey: expect.any(String),
        waiting,
      })
    })

    const entries = [
      ['Desktop', 'nuphos', true],
      ['Web', 'nuphos', true],
      ['iOS', 'nuphos', true],
      ['Android', 'nuphos', true],
      ['Slack', 'slack', true],
      ['Telegram', 'telegram', true],
      ['WhatsApp', 'whatsapp', true],
      ['GitHub', 'github', true],
      ['Scheduled automation', 'agent.resource', true],
      ['Manual automation', 'agent.resource', true],
      ['Event automation', 'agent.resource', true],
      ['Webhook automation', 'agent.resource', true],
      ['Location automation', 'agent.resource', true],
      ['CLI', 'nuphos', false],
      ['Agent', 'agent.thread', false],
      ['Reminder', 'agent.resource', false],
      ['Decision reply', 'nuphos', false],
      ['Continuation', 'nuphos', false],
    ] as const

    test.each(entries)(
      '%s applies the same chain rule straight away and through the queue',
      async (name, source, reset) => {
        await chain()
        for (const queued of [false, true]) {
          const isApp = source === 'nuphos'
          const accepted = isApp
            ? (
                await acceptClientTail(
                  {
                    id: d,
                    messages: [input()],
                    ...(name === 'Decision reply' ? { decisionReplyTo: 'decision' } : {}),
                    ...(name === 'Continuation' ? { resume: true } : {}),
                  },
                  d,
                  userId,
                  await row(d),
                  userId,
                  undefined,
                  undefined,
                  teamId,
                  name !== 'CLI',
                )
              )[0]!
            : input(
                reset
                  ? startQuestionChain(systemSender(source, name), `${name}:${queued}`)
                  : systemSender(source, name),
              )
          const attribution = parseMessageMetadata(accepted.metadata)

          expect(!!attribution?.startsQuestionChain).toBe(reset)
          expect(attributionHeader(accepted.id, attribution)).not.toContain('startsQuestionChain')

          await agentConversations().updateOne(
            { sessionId: d },
            { $set: { mexericaBotPass: { passes: 3, waiting: [] } } },
          )
          if (queued) {
            const entry = buildPendingUserMessage({
              source: isApp ? 'app' : source,
              renderedText: 'Continue',
              metadata: attribution,
            })

            expect(await enqueuePendingUserMessage(userId, d, entry)).toBe(true)
            const [waiting] = await drainPendingUserMessages(userId, d)

            expect(waiting?.metadata?.startsQuestionChain).toEqual(attribution?.startsQuestionChain)
            await prepare(d, [input(waiting?.metadata)])
          } else {
            await prepare(d, [accepted])
          }
          if (reset)
            expect((await row(d))?.mexericaBotPass).toMatchObject({
              passes: 0,
              turnKey: expect.any(String),
              waiting: [],
            })
          else await expectRefusal(d, e, 'passes')

          // The same request can reappear under a different message and turn ID.
          await agentConversations().updateOne(
            { sessionId: d },
            { $set: { mexericaBotPass: { passes: 3, waiting: [] } } },
          )
          await prepare(d, [input(attribution)])
          await expectRefusal(d, e, 'passes')
        }
      },
    )

    test('a colleague reading a shared job cannot see the private destination name', async () => {
      await chain()
      await send(d, helper)
      await open(helper)
      await agentConversations().updateOne(
        { sessionId: helper },
        {
          $set: { generalAccess: 'none', participantIds: [colleagueId] },
        },
      )
      await expectRefusal(helper, e, 'passes')

      expect((await detailRequest(e, colleagueToken)).status).toBe(404)
      expect((await detailRequest(e)).status).toBe(200)
      expect((await view(helper)).timelineEvents[0]?.text).toContain('Agent E')
      const colleague = await view(helper, colleagueToken)

      expect(colleague.timelineEvents[0]).toMatchObject({
        reason: 'passes',
        text: 'A pergunta não foi enviada: ela já tinha passado 3 vezes entre Agentes. Escreva aqui para continuar.',
      })
      expect(JSON.stringify(colleague.timelineEvents)).not.toContain(e)
    })

    test('an unavailable destination is refused before asking permission to share', async () => {
      await agentConversations().updateOne({ sessionId: a }, { $set: { reservedFromBots: true } })
      offline = true
      const result = await threadShareGate(actor(a), e, 'Can you help?', {
        ask: () => {
          throw new Error('Unexpected approval card')
        },
        language: async () => 'pt-BR',
      })

      expect(result).toHaveProperty(
        'refusal',
        expect.stringContaining('Question refused (unavailable):'),
      )
      expect(delivered).toHaveLength(0)
      expect(await usage().countDocuments({ teamId })).toBe(0)
      expect((await view(a)).timelineEvents[0]?.reason).toBe('unavailable')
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
