// A Berga step's Task reports in the automatic turn that follows its answered question, against a
// real MongoDB. Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { answerDecision } from '@/lib/agent/decision-answer'
import { addInputRequest } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { reportTask, taskReports } from '@/lib/agent/task-reports'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'
import { teamWebhooks } from '@/lib/webhooks/store'

import { bergaDispatchDeps, dispatchBerga, setupBergaDispatch } from './dispatch'
import { bergaRequests } from './dispatch-store'
import { registerBerga } from './routes'

import type { AgentConversation } from '@/lib/agent/db'

const id = () => new ObjectId().toHexString()
const USER = id()
const OTHER = id()
const TEAM = id()
const BERGA = id()
const INBOX = id()
const AGENDA = id()
const HOOK = new ObjectId()
const actor = { userId: USER, teamId: TEAM, sessionId: BERGA, locale: 'pt-BR' }

const started: string[] = []
const answerTurns: { sessionId: string; source: string }[] = []
const queued: string[] = []
const real = { ...bergaDispatchDeps }

useRedis({ redisEnabled: () => true })
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' }) })
useAgentRunStore({
  getActiveAgentRunForSession: () => Promise.resolve(null),
  readRunChannels: () => Promise.resolve([]),
})
useThreadQueue({
  enqueueTaskReport: (reportId) => {
    queued.push(reportId)

    return Promise.resolve()
  },
})
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
  setThreadModel: () => Promise.resolve({}),
})
useConversationTurn({
  startConversationTurn: (data, _conversation, _text, source) => {
    answerTurns.push({ sessionId: data.targetSessionId, source })

    return Promise.resolve({ status: 'started', run: Promise.resolve() } as never)
  },
  executeConversationTurn: () => Promise.resolve(),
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
const bot = (sessionId: string, title: string) =>
  conversation(sessionId, {
    title,
    avatar: '05-rembrandt',
    agentRuntime: 'claude-code',
    runtimeId: 'runtime-1',
  })

const shared = (...participantIds: string[]) => ({ generalAccess: 'none' as const, participantIds })

/** What the runtime asks before report_task, in the turn the source starts. */
function askToReport(sessionId: string, source: string) {
  return handleOpenAbPermissionRequest({
    userId: USER,
    conversationId: sessionId,
    request: {
      sessionId: 'openab-session',
      toolCall: { toolCallId: 'report', title: 'mcp__nuphos-tools__report_task' },
      options: [
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
      ],
    },
    emit: () => undefined,
    handleTool: () => undefined,
    run: { deadlineAt: Date.now() + 60_000, trace: { route: source } },
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a Berga step reports after its question', () => {
  const clean = async () => {
    for (const name of ['agent_conversations', 'agent_task_reports', 'auto_mode_authorizations'])
      await db()
        .collection(name)
        .deleteMany({ userId: { $in: [USER, OTHER] } })
    await bergaRequests().deleteMany({ userId: USER })
    await teamWebhooks().deleteMany({ teamId: TEAM })
  }

  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
  })

  afterAll(async () => {
    await clean()
    Object.assign(bergaDispatchDeps, real)
    await closeDb()
  })

  beforeEach(async () => {
    started.length = 0
    answerTurns.length = 0
    queued.length = 0
    await clean()
    await agentConversations().insertMany([
      conversation(BERGA, { title: 'BERGA', metadata: { source: 'agent.berga' } }),
      bot(INBOX, 'Inbox'),
      bot(AGENDA, 'Agenda'),
    ])
    Object.assign(bergaDispatchDeps, real, {
      startTurn: (data: { targetSessionId: string }) => {
        started.push(data.targetSessionId)

        return Promise.resolve()
      },
      pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
      releaseRoute: () => Promise.resolve(),
    })
  })

  test('report_task runs, the step ends ready and the dependent one starts', async () => {
    await dispatchBerga(actor, 'question', [
      { botId: INBOX, title: 'Check the contract', prompt: 'Find the signed contract.' },
      { botId: AGENDA, title: 'Book the meeting', prompt: 'Book it.', dependsOn: [0] },
    ])
    const task = started[0]!

    await addInputRequest(task, USER, {
      id: 'q',
      category: 'approval',
      question: 'Proceed?',
      body: 'Confirm',
      askedAt: new Date(),
    })
    await answerDecision({
      conversation: (await agentConversations().findOne({ sessionId: task }))!,
      requestId: 'q',
      answer: { text: 'Yes' },
      actor: { id: USER, displayName: 'Owner' },
      teamId: TEAM,
    })
    expect(answerTurns).toEqual([{ sessionId: task, source: 'agent.resource' }])
    expect(await askToReport(task, answerTurns[0]!.source)).toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' },
    })
    await reportTask(USER, TEAM, task, { reportId: 'r', status: 'ready', summary: 'Found it.' })
    await deliverTaskReport(queued[0]!)
    const doc = (await bergaRequests().findOne({ userId: USER }))!

    expect(doc.steps.map((step) => step.status)).toEqual(['ready', 'running'])
    expect(started).toHaveLength(2)
    expect(await taskReports().countDocuments({ sessionId: task })).toBe(1)
  })

  const refused = { outcome: { outcome: 'selected', optionId: 'reject-once' } } as const
  const task = { sessionId: 'report-task', parentSessionId: INBOX }

  test.each([
    ['there is no origin', { parentSessionId: undefined }, {}],
    ['the origin is gone', { parentSessionId: 'deleted' }, {}],
    ['the origin is another person’s', {}, { userId: OTHER }],
    ['the origin is another team’s', {}, { teamId: id() }],
    ['the origin is archived', {}, { archivedAt: new Date() }],
    ['the origin is a channel', {}, { kind: 'channel' as const }],
    ['the Task is archived', { archivedAt: new Date() }, {}],
  ])('report_task is still refused when %s', async (_case, own, origin) => {
    await agentConversations().insertOne(conversation(task.sessionId, { ...task, ...own }))
    await agentConversations().updateOne(
      { sessionId: INBOX },
      { $set: { title: 'Inbox', ...origin } },
    )

    expect(await askToReport(task.sessionId, 'agent.resource')).toEqual(refused)
  })

  const allowed = { outcome: { outcome: 'selected', optionId: 'allow-once' } } as const
  const closed = { generalAccess: 'none' as const }
  const open = { generalAccess: 'view' as const }
  const forged = { requestId: `berga:${'a'.repeat(16)}:${'b'.repeat(24)}:0`, promptHash: 'c' }

  test.each([
    ['both are the person’s alone', closed, closed, allowed],
    ['the team reads both', open, open, allowed],
    ['the same colleague reads both', shared(OTHER), shared(OTHER), allowed],
    ['the team reads the origin and not the Task', closed, open, refused],
    ['a colleague reads the origin and not the Task', closed, shared(OTHER), refused],
    ['the Task only names itself a Berga step', { ...closed, delegation: forged }, open, refused],
    ['it would leave through a webhook', closed, { ...closed, webhookId: `${HOOK}` }, refused],
  ])('who else reads the report decides it: %s', async (_case, own, origin, outcome) => {
    await teamWebhooks().insertOne({
      _id: HOOK,
      teamId: TEAM,
      name: 'Endpoint',
      url: 'https://example.com/hook',
      events: ['task.reported'],
      headers: [],
      enabled: true,
      createdBy: USER,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    await agentConversations().insertMany([
      conversation('report-origin', origin),
      conversation(task.sessionId, { parentSessionId: 'report-origin', ...own }),
    ])

    expect(await askToReport(task.sessionId, 'agent.resource')).toEqual(outcome)
  })
})
