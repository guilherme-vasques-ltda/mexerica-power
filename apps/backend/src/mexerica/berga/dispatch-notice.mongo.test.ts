// A finished Berga request whose origin chat is busy with a person's turn: the notice queues
// behind it and never interrupts or cancels it. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { taskReports } from '@/lib/agent/task-reports'
import { resetTurnRunner, installTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'

import { bergaDispatchDeps, dispatchBerga, setupBergaDispatch } from './dispatch'
import { bergaRequests } from './dispatch-store'
import { registerBerga } from './routes'

import type { AgentConversation } from '@/lib/agent/db'
import type { TaskStatus } from '@/lib/agent/task-reports'
import type { ThreadTurn } from '@/lib/agent/thread-bridge'

const id = () => new ObjectId().toHexString()
const USER = id()
const TEAM = id()
const BERGA = id()
const INBOX = id()
const OTHER = id()
const actor = { userId: USER, teamId: TEAM, sessionId: BERGA, locale: 'pt-BR' }

const real = { ...bergaDispatchDeps }
let humanTurnActive = false
let startedRuns = 0

useRedis({ redisEnabled: () => true })
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' }) })
useAgentRunStore({
  getActiveAgentRunForSession: (userId, sessionId) =>
    Promise.resolve(
      humanTurnActive && userId === USER && sessionId === BERGA
        ? ({
            streamId: 'human-turn',
            startedAt: new Date().toISOString(),
            actorUserId: USER,
            runtimeOwned: false,
            channelIds: [],
          } as never)
        : null,
    ),
  readRunChannels: () => Promise.resolve([]),
})
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
})

const conversation = (sessionId: string, extra: Partial<AgentConversation> = {}) => ({
  sessionId,
  userId: USER,
  teamId: TEAM,
  title: 'Chat',
  firstMessage: '',
  messageCount: 1,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})
const requestOf = async () => (await bergaRequests().findOne({ userId: USER }))!

async function report(
  taskId: string,
  status: TaskStatus,
  summary: string,
  { bot = INBOX, ...mark }: { bot?: string; askedByOthers?: true } = {},
) {
  const reportId = id()
  const at = new Date()
  const data = { outcome: 'done', evidence: 'Checked the source.', remaining: '' }

  await taskReports().insertOne({
    _id: reportId,
    userId: USER,
    teamId: TEAM,
    sessionId: taskId,
    parentSessionId: bot,
    reportId,
    status,
    summary,
    data,
    ...mark,
    createdAt: at,
  })
  await agentConversations().updateOne(
    { sessionId: taskId },
    { $set: { taskReport: { id: reportId, status, summary, data, at } } },
  )

  return reportId
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA result notice on a busy chat', () => {
  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
    installTurnRunner({
      runAgentForTrigger: () => {
        startedRuns++

        return Promise.resolve({ status: 'completed' } as never)
      },
    })
  })

  afterAll(async () => {
    resetTurnRunner()
    for (const name of ['agent_conversations', 'agent_task_reports'])
      await db().collection(name).deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    Object.assign(bergaDispatchDeps, real)
    await closeDb()
  })

  beforeEach(async () => {
    humanTurnActive = false
    startedRuns = 0
    localQueues.clear()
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
      startTurn: () => Promise.resolve(),
      stopThread: () => Promise.resolve(),
      pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
      releaseRoute: () => Promise.resolve(),
    })
  })

  test('a notice for a finished request queues behind the person’s turn and leaves it running', async () => {
    humanTurnActive = true
    const view = await dispatchBerga(actor, 'busy-human', [
      { botId: INBOX, title: 'Check the contract', prompt: 'Find it.' },
    ])
    const step = (await requestOf()).steps[0]!
    const { deliverTaskReport } = await import('@/lib/agent/task-report-delivery')

    await deliverTaskReport(await report(step.sessionId, 'done', 'Contract saved.'))
    const queued = localQueues.get(pendingKey(USER, BERGA)) ?? []

    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({
      id: `berga-result-${view.id}`,
      source: 'agent.resource',
    })
    expect(queued[0]!.renderedText).toContain('Contract saved.')
    expect(queued[0]!.renderedText).toContain('Detalhes do desfecho')
    expect(startedRuns).toBe(0)
    expect(humanTurnActive).toBe(true)
    const doc = await requestOf()

    expect(doc.status).toBe('done')
    expect(doc.delivery?.deliveredAt).toBeInstanceOf(Date)
    expect(doc.delivery?.via).toBe('turn')
  })

  test.each([{}, { askedByOthers: true as const }])(
    'a report keeps who asked for it, in the next step and in the result (%o)',
    async (mark) => {
      humanTurnActive = true
      const started: ThreadTurn[] = []

      bergaDispatchDeps.startTurn = (turn) => {
        started.push(turn)

        return Promise.resolve()
      }
      await agentConversations().insertOne(
        conversation(OTHER, {
          title: 'Other',
          avatar: '05-rembrandt',
          agentRuntime: 'claude-code',
          runtimeId: 'runtime-1',
        }),
      )
      await dispatchBerga(actor, 'two-steps', [
        { botId: INBOX, title: 'Check the contract', prompt: 'Find it.' },
        { botId: OTHER, title: 'Send it', prompt: 'Send it.', dependsOn: [0] },
      ])
      const { deliverTaskReport } = await import('@/lib/agent/task-report-delivery')
      const [first, second] = (await requestOf()).steps

      await deliverTaskReport(await report(first!.sessionId, 'done', 'Contract saved.', mark))
      await deliverTaskReport(await report(second!.sessionId, 'done', 'Sent.', { bot: OTHER }))
      const [notice] = localQueues.get(pendingKey(USER, BERGA)) ?? []

      expect(started.map((turn) => turn.askedByOthers)).toEqual([undefined, mark.askedByOthers])
      expect(notice?.metadata?.askedByOthers).toBe(mark.askedByOthers)
      for (const { askedFrom } of [...started, notice!.metadata!])
        expect(askedFrom).toMatchObject({ sessionId: actor.sessionId })
    },
  )
})
