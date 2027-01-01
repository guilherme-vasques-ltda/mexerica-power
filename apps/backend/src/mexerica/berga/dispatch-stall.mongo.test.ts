// A BERGA step that stops without a report, against a real MongoDB, a real Redis and real BullMQ
// workers on the same job names the server uses. Runs when TEST_MONGODB_URI is set; the Redis is
// TEST_REDIS_URL, or the local one that CI and docker compose start.
import { Queue, Worker } from 'bullmq'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { enqueueReport } from '@/lib/agent/task-report-queue'
import { recoverTaskReports, taskReports } from '@/lib/agent/task-reports'
import { TRIGGER_WORKER_CONCURRENCY } from '@/lib/agent/trigger-scheduler-setup'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'

import {
  bergaDispatchDeps,
  dispatchBerga,
  listBergaRequests,
  recoverBergaDispatch,
  setupBergaDispatch,
  stopBerga,
} from './dispatch'
import { startOverCeiling } from './dispatch-ceiling'
import { bergaRequests, LIMITS } from './dispatch-store'
import { confirmRetryOutput } from './retry-evidence'
import { registerBerga } from './routes'
import { refuse } from './routing-text'

import type { AgentConversation } from '@/lib/agent/db'
import type { TaskStatus } from '@/lib/agent/task-reports'

const id = () => new ObjectId().toHexString()
const USER = id()
const TEAM = id()
const BERGA = id()
const INBOX = id()
const actor = { userId: USER, teamId: TEAM, sessionId: BERGA, locale: 'pt-BR' }
const scope = { teamId: TEAM, userId: USER }
const redisUrl = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/5'
const prefix = `berga-stall-${id()}`

let activeRun = false
const liveSessions = new Set<string>()
let taskQueue: Queue | undefined
const queueOf = () => taskQueue!
const turns: { sessionId: string; messageId: string; text: string }[] = []
const started: { botId: string; taskId: string; messageId: string; prompt: string }[] = []
const stopped: string[] = []
const real = { ...bergaDispatchDeps }

useRedis({ redisEnabled: () => true })
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' }) })
useAgentRunStore({
  getActiveAgentRunForSession: () =>
    Promise.resolve(
      activeRun ? { streamId: 's', startedAt: null, actorUserId: null, runtimeOwned: false } : null,
    ),
  getActiveAgentRunsForSessions: (sessions) =>
    Promise.resolve(
      sessions.map((session) =>
        liveSessions.has(session.sessionId)
          ? {
              streamId: 's',
              startedAt: null,
              actorUserId: null,
              runtimeOwned: false,
              channelIds: [],
            }
          : null,
      ),
    ),
  readRunChannels: () => Promise.resolve([]),
})
useThreadQueue({ enqueueTaskReport: (reportId) => enqueueReport(queueOf(), reportId) })
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
})
useConversationTurn({
  executeConversationTurn: (data, _target, text) => {
    turns.push({ sessionId: data.targetSessionId, messageId: data.messageId, text })

    return Promise.resolve()
  },
})

const conversation = (sessionId: string, extra: Partial<AgentConversation> = {}) => ({
  sessionId,
  userId: USER,
  teamId: TEAM,
  title: 'Chat',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})

const requestOf = async () => (await bergaRequests().findOne({ userId: USER }))!
const taskOf = async () => (await requestOf()).steps[0]!

/** As if the step had been quiet for longer than the stall limit. */
async function goQuiet() {
  const old = new Date(Date.now() - LIMITS.stallMs - 60_000)
  const task = await taskOf()

  await bergaRequests().updateOne(
    { userId: USER },
    { $set: { 'steps.0.startedAt': old, ...(task.retriedAt ? { 'steps.0.retriedAt': old } : {}) } },
  )
  await agentConversations().updateOne(
    { sessionId: task.sessionId },
    { $set: { lastActiveAt: old } },
  )
}

/** What report_task records for a Task under a Bot, as the native tool does. */
async function report(taskId: string, status: TaskStatus, summary: string) {
  const reportId = id()
  const data =
    status === 'done' ? { outcome: 'done', evidence: 'Checked the original source.' } : undefined

  await taskReports().insertOne({
    _id: reportId,
    userId: USER,
    teamId: TEAM,
    sessionId: taskId,
    parentSessionId: INBOX,
    reportId,
    status,
    summary,
    ...(data ? { data } : {}),
    createdAt: new Date(),
  })
  await agentConversations().updateOne(
    { sessionId: taskId },
    {
      $set: {
        taskReport: { id: reportId, status, summary, ...(data ? { data } : {}), at: new Date() },
      },
    },
  )

  return reportId
}

const dispatch = (turnKey: string) =>
  dispatchBerga(actor, turnKey, [{ botId: INBOX, title: 'Find it', prompt: 'Find the contract.' }])

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA stalled step, on a real queue', () => {
  let queue: Queue
  const workers: Worker[] = []
  const connection = { url: redisUrl, maxRetriesPerRequest: null }
  // The two jobs the server's scheduler worker runs for BERGA, on two replicas at once.
  const work = () =>
    new Worker(
      'berga-stall',
      async (job) => {
        if (job.name === 'task-report') await deliverTaskReport(job.data.reportId)
        if (job.name === 'recover-task-reports') {
          await recoverTaskReports()
          await recoverBergaDispatch()
        }
      },
      { connection, prefix, concurrency: TRIGGER_WORKER_CONCURRENCY },
    )

  /** Waits until the queue holds no job that is waiting, running or delayed. */
  async function idle() {
    let quiet = 0

    for (let i = 0; i < 400 && quiet < 3; i++) {
      const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized')

      quiet = Object.values(counts).some((count) => count > 0) ? 0 : quiet + 1
      await Bun.sleep(25)
    }
  }
  const sweep = async (times = 1) => {
    await Promise.all(
      Array.from({ length: times }, () =>
        queue.add('recover-task-reports', {}, { removeOnComplete: true, removeOnFail: true }),
      ),
    )
    await idle()
  }
  const send = async (reportId: string) => {
    await enqueueReport(queue, reportId)
    await idle()
  }

  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
    queue = new Queue('berga-stall', { connection, prefix })
    taskQueue = queue
    workers.push(work(), work())
    await Promise.all(workers.map((worker) => worker.waitUntilReady()))
  })

  afterAll(async () => {
    await Promise.all(workers.map((worker) => worker.close()))
    await queue.obliterate({ force: true })
    await queue.close()
    for (const name of ['agent_conversations', 'agent_task_reports'])
      await db().collection(name).deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    Object.assign(bergaDispatchDeps, real)
    await closeDb()
  })

  beforeEach(async () => {
    activeRun = false
    liveSessions.clear()
    for (const list of [turns, started, stopped]) list.length = 0
    await queue.drain(true)
    for (const name of ['agent_conversations', 'agent_task_reports'])
      await db().collection(name).deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    await agentConversations().insertMany([
      conversation(BERGA, { title: 'BERGA', metadata: { source: 'agent.berga' } }),
      conversation(INBOX, {
        title: 'Inbox',
        avatar: '05-rembrandt',
        instructions: 'Inbox rules',
        agentRuntime: 'claude-code',
        runtimeId: 'runtime-1',
      }),
    ])
    Object.assign(bergaDispatchDeps, real, {
      startTurn: (data: {
        sessionId: string
        targetSessionId: string
        messageId: string
        prompt: string
      }) => {
        started.push({
          botId: data.sessionId,
          taskId: data.targetSessionId,
          messageId: data.messageId,
          prompt: data.prompt,
        })

        return Promise.resolve()
      },
      stopThread: (_actor: unknown, threadId: string) => {
        stopped.push(threadId)

        return Promise.resolve()
      },
      pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
      releaseRoute: () => Promise.resolve(),
    })
  })

  test('a reviewed turn cannot bypass the card by racing or resending after a refusal', async () => {
    const { claimReviewMode } = await import('./request-slots')
    const key = crypto.randomUUID()
    const races = await Promise.allSettled([
      claimReviewMode(key, true, actor),
      claimReviewMode(key, true, actor),
    ])

    expect(races.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await expect(claimReviewMode(key, false, actor)).rejects.toThrow()
    const direct = crypto.randomUUID()

    await claimReviewMode(direct, false, actor)
    await claimReviewMode(direct, false, actor)
    await expect(claimReviewMode(direct, true, actor)).rejects.toThrow()
  })

  test('decline, expiry or changed instructions leave nothing running or reserved', async () => {
    const { confirmDistribution } = await import('./dispatch-review')
    const doc = {
      ...actor,
      originSessionId: BERGA,
      steps: [
        {
          botId: INBOX,
          title: 'Find',
          prompt: 'Read the invoice',
          index: 0,
          dependsOn: [],
          key: 'test',
          method: {
            packageId: 'inbox',
            skill: 'mail',
            accounts: [{ provider: 'outlook', account: 'private-account-name' }],
          },
        },
      ],
    } as unknown as import('./dispatch-store').BergaRequestDoc
    let reservations = 0

    bergaDispatchDeps.pickRoute = async () => {
      reservations++

      return { reason: 'reserved' }
    }
    bergaDispatchDeps.forecastRoute = async () => ({ runtimeId: 'id', reason: 'Office' })
    for (const answer of ['rejected', 'unanswered'] as const)
      await expect(confirmDistribution(doc, async () => answer)).rejects.toThrow()
    await confirmDistribution(doc, async (_doc, line) => {
      expect(line.split('\n')[0]).toBe(
        'Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho.',
      )
      expect(line).toContain('Office')
      expect(line).toContain('Read the invoice')
      expect(line).not.toContain('Inbox rules')
      expect(line).toContain('inbox / mail · outlook')
      expect(line).not.toContain('private-account-name')
      expect(line).toContain('não amplia acesso')
      expect(line).toContain('nova mensagem')

      return 'approved'
    })
    await confirmDistribution({ ...doc, locale: 'en' }, async (_doc, line) => {
      expect(line.split('\n')[0]).toBe(
        'Review requests before sending. This only approves assigning the work.',
      )

      return 'approved'
    })
    await expect(
      confirmDistribution(doc, async () => {
        await agentConversations().updateOne(
          { sessionId: INBOX },
          { $set: { instructions: 'Changed' } },
        )

        return 'approved'
      }),
    ).rejects.toThrow()
    expect(reservations).toBe(0)
    expect(started).toHaveLength(0)
  })

  test('a reviewed step does not launch if instructions change during task preparation', async () => {
    const { reviewedStep } = await import('./dispatch-review')
    const { startStep } = await import('./dispatch-step')

    await dispatch('changed-after-preparation')
    started.length = 0
    const doc = await requestOf()
    const step = doc.steps[0]!
    const bot = (await agentConversations().findOne({ sessionId: INBOX }))!
    const route = { reason: 'Bot machine' }
    const { stamp } = await reviewedStep(doc, step, bot, route)

    await bergaRequests().updateOne(
      { _id: doc._id },
      { $set: { 'steps.0.status': 'pending', 'steps.0.reviewStamp': stamp } },
    )
    const current = await requestOf()

    bergaDispatchDeps.forecastRoute = async () => route
    bergaDispatchDeps.prepareThread = async () => {
      await agentConversations().updateOne(
        { sessionId: INBOX },
        { $set: { instructions: 'Changed after preparation' } },
      )

      return { threadId: step.sessionId, messageId: 'message' } as never
    }
    await startStep(current, current.steps[0]!)
    expect(started).toHaveLength(0)
    expect((await taskOf()).status).toBe('failed')
  })

  test('a reviewed step cannot retry after its expected destination changes', async () => {
    const { reviewedStep } = await import('./dispatch-review')

    await dispatch('changed-on-retry')
    const doc = await requestOf()
    const step = doc.steps[0]!
    const bot = (await agentConversations().findOne({ sessionId: INBOX }))!
    const { stamp } = await reviewedStep(doc, step, bot, step.route)

    await bergaRequests().updateOne({ _id: doc._id }, { $set: { 'steps.0.reviewStamp': stamp } })
    bergaDispatchDeps.forecastRoute = async () => ({ runtimeId: 'another', reason: 'Changed' })
    await goQuiet()
    await sweep(8)
    expect(started).toHaveLength(1)
    expect((await taskOf()).status).toBe('failed')
  })

  test('a reviewed retry checks the actual computer even when the forecast stays the same', async () => {
    const { reviewedStep } = await import('./dispatch-review')

    await dispatch('moved-on-retry')
    const doc = await requestOf()
    const step = doc.steps[0]!
    const bot = (await agentConversations().findOne({ sessionId: INBOX }))!
    const { stamp } = await reviewedStep(doc, step, bot, step.route)

    await bergaRequests().updateOne({ _id: doc._id }, { $set: { 'steps.0.reviewStamp': stamp } })
    bergaDispatchDeps.forecastRoute = async () => step.route!
    await agentConversations().updateOne(
      { sessionId: step.sessionId },
      { $set: { runtimeId: 'moved' } },
    )
    await goQuiet()
    await sweep(8)
    expect(started).toHaveLength(1)
    expect((await taskOf()).status).toBe('failed')
  })

  test('a quiet step is asked again once, in the same Task, however many sweeps run', async () => {
    await dispatch('retry-once')
    const task = await taskOf()

    await sweep(4)
    expect(started).toHaveLength(1)
    await goQuiet()
    await sweep(8)
    expect(started).toHaveLength(2)
    expect(started[1]).toMatchObject({
      taskId: task.sessionId,
    })
    expect(started[1]!.prompt).toContain('one automatic retry')
    expect(await agentConversations().countDocuments({ parentSessionId: INBOX })).toBe(1)
    const after = await taskOf()

    expect(after).toMatchObject({ status: 'running', sessionId: task.sessionId })
    expect(after.retriedAt).toBeInstanceOf(Date)
    expect(after.retryId).toBe(started[1]!.messageId)
    await confirmRetryOutput({ ...scope, sessionId: task.sessionId }, `${after.retryId}-old`)
    expect((await taskOf()).retryRespondedAt).toBeUndefined()
    await confirmRetryOutput({ ...scope, sessionId: task.sessionId }, after.retryId)
    expect((await taskOf()).retryRespondedAt).toBeInstanceOf(Date)
    expect((await requestOf()).status).toBe('running')
    expect(turns).toHaveLength(0)
  })

  test('the retried step reports through the queue and the chat is answered exactly once', async () => {
    const view = await dispatch('retry-then-report')
    const task = await taskOf()

    await goQuiet()
    await sweep(3)
    expect(started).toHaveLength(2)
    const reportId = await report(task.sessionId, 'done', 'Contract signed in March.')

    await send(reportId)
    await send(reportId)
    await deliverTaskReport(reportId)
    await sweep(5)
    expect(started).toHaveLength(2)
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
    expect(turns[0]!.text).toContain('Contract signed in March.')
    const doc = await requestOf()

    expect(doc.status).toBe('done')
    expect(doc.delivery?.deliveredAt).toBeInstanceOf(Date)
    expect((await taskReports().findOne({ _id: reportId }))?.deliveredAt).toBeInstanceOf(Date)
  })

  test('a step that goes quiet again fails with a clear reason, says so once, and is not asked a third time', async () => {
    const view = await dispatch('retry-then-fail')

    await goQuiet()
    await sweep(3)
    expect(started).toHaveLength(2)
    expect((await taskOf()).status).toBe('running')
    await goQuiet()
    await sweep(8)
    const doc = await requestOf()

    expect(started).toHaveLength(2)
    expect(doc.status).toBe('failed')
    expect(doc.steps[0]).toMatchObject({
      status: 'failed',
      reasonCode: 'stalled_after_retry',
      reason: expect.stringContaining('even after one automatic retry'),
    })
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
    expect(turns[0]!.text).toContain('even after one automatic retry')
    const [listed] = await listBergaRequests(scope)

    expect(listed?.steps[0]).toMatchObject({ status: 'failed', reasonCode: 'stalled_after_retry' })
  })

  test('a step that is still alive is neither retried nor failed', async () => {
    await dispatch('alive')
    const task = await taskOf()
    const filter = { sessionId: task.sessionId }
    const question = {
      id: 'q',
      category: 'approval',
      question: 'Proceed?',
      body: 'Confirm',
      askedAt: new Date(),
      status: 'open',
    } as const

    await goQuiet()
    activeRun = true
    await sweep(2)
    activeRun = false
    await agentConversations().updateOne(filter, { $set: { inputRequests: [question] } })
    await sweep(2)
    await agentConversations().updateOne(filter, { $unset: { inputRequests: '' } })
    await enqueuePendingUserMessage(
      USER,
      task.sessionId,
      buildPendingUserMessage({ renderedText: 'waiting', source: 'app' }),
    )
    await sweep(2)
    await clearPendingUserMessages(USER, task.sessionId)
    expect(started).toHaveLength(1)
    expect((await taskOf()).retriedAt).toBeUndefined()
    await agentConversations().updateOne(filter, { $set: { lastActiveAt: new Date() } })
    await bergaRequests().updateOne({ userId: USER }, { $set: { 'steps.0.startedAt': new Date() } })
    await sweep(2)
    expect(started).toHaveLength(1)
    expect((await taskOf()).status).toBe('running')
  })

  test('a Task waiting on a thread it started, or one of that thread’s, is not stopped while that thread runs', async () => {
    await dispatch('child-running')
    const task = await taskOf()
    const child = id()
    const grandchild = id()

    await agentConversations().insertMany([
      conversation(child, { parentSessionId: task.sessionId, title: 'Child' }),
      conversation(grandchild, { parentSessionId: child, title: 'Grandchild' }),
    ])
    await goQuiet()
    liveSessions.add(child)
    await sweep(3)
    liveSessions.clear()
    liveSessions.add(grandchild)
    await sweep(3)
    expect(started).toHaveLength(1)
    expect((await taskOf()).retriedAt).toBeUndefined()
    liveSessions.clear()
    await sweep(3)
    expect(started).toHaveLength(2)
    expect((await taskOf()).retriedAt).toBeInstanceOf(Date)
  })

  test('a Bot that is no longer eligible gets no retry, and the step fails with why', async () => {
    const view = await dispatch('bot-changed')

    await agentConversations().updateOne({ sessionId: INBOX }, { $set: { archivedAt: new Date() } })
    await goQuiet()
    await sweep(3)
    const doc = await requestOf()

    expect(started).toHaveLength(1)
    expect(doc.steps[0]).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('is archived'),
    })
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
  })

  test('a report that arrived before the sweep is read instead of retrying', async () => {
    const view = await dispatch('late-report')
    const task = await taskOf()

    await goQuiet()
    await report(task.sessionId, 'done', 'Found it.')
    await sweep(4)
    expect(started).toHaveLength(1)
    expect((await requestOf()).status).toBe('done')
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
  })

  test('a retry over the spend ceiling, or with no valid measure, asks nothing', async () => {
    await dispatch('turn-1')
    await goQuiet()
    const task = (await taskOf()).sessionId
    const checked: string[] = []

    bergaDispatchDeps.checkCeiling = (_scope, _bot, stoppedTask) => {
      checked.push(stoppedTask)

      return Promise.reject(refuse('spend_unmeasured', 'Spend ceiling cannot be checked'))
    }
    await sweep(2)
    expect(checked).toEqual([task])
    expect(started).toHaveLength(1)
    const held = await taskOf()

    expect(held).toMatchObject({
      status: 'waiting',
      sessionId: task,
      ceilingWait: { kind: 'unmeasured' },
      reason: 'Spend ceiling cannot be checked',
    })
    await startOverCeiling(scope, {
      requestId: (await requestOf())._id,
      index: 0,
      receipt: held.ceilingWait!.receipt,
    })
    expect(started.map(({ taskId }) => taskId)).toEqual([task, task])
    expect(started[1]?.prompt).toContain('First read what this Task already did')
    expect((await taskOf()).status).toBe('running')
  })

  test('a retry that cannot start fails the step with the reason and answers once', async () => {
    const view = await dispatch('retry-refused')

    bergaDispatchDeps.startTurn = () =>
      Promise.reject(new Error('The target thread cannot run: computer offline.'))
    await goQuiet()
    await sweep(4)
    const doc = await requestOf()

    expect(doc.steps[0]).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('computer offline'),
    })
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
  })

  test('a stop that lands while the retry starts still reaches the Task', async () => {
    const view = await dispatch('retry-stopped')
    const task = await taskOf()

    bergaDispatchDeps.startTurn = async () => {
      await stopBerga(scope, view.id)
    }
    await goQuiet()
    await sweep(3)
    expect((await requestOf()).status).toBe('stopped')
    expect(stopped.filter((threadId) => threadId === task.sessionId).length).toBeGreaterThan(0)
    expect(turns).toHaveLength(0)
  })
})
