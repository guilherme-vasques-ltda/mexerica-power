// Structured step outcomes against a real MongoDB, through the native Task and report paths.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { taskReports } from '@/lib/agent/task-reports'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'

import {
  bergaDispatchDeps,
  dispatchBerga,
  listBergaOverviewRequests,
  listBergaRequests,
  recoverBergaDispatch,
  setupBergaDispatch,
  stopBerga,
} from './dispatch'
import { checkProgress, ingestReport } from './dispatch-step'
import { bergaRequests, LIMITS } from './dispatch-store'
import { registerBerga } from './routes'

import type { AgentConversation } from '@/lib/agent/db'
import type { TaskStatus } from '@/lib/agent/task-reports'

const id = () => new ObjectId().toHexString()
const USER = id()
const TEAM = id()
const BERGA = id()
const INBOX = id()
const AGENDA = id()
const actor = { userId: USER, teamId: TEAM, sessionId: BERGA, locale: 'pt-BR' }
const scope = { teamId: TEAM, userId: USER }

const turns: { sessionId: string; messageId: string; text: string }[] = []
const started: { botId: string; taskId: string; messageId: string; prompt: string }[] = []
const real = { ...bergaDispatchDeps }

useRedis({ redisEnabled: () => true })
useIdentity({
  getTeamMembership: (userId: string) =>
    Promise.resolve(userId === USER ? { role: 'MEMBER' } : null),
})
useAgentRunStore({
  getActiveAgentRunForSession: () => Promise.resolve(null),
  getActiveAgentRunsForSessions: (sessions) => Promise.resolve(sessions.map(() => null)),
  readRunChannels: () => Promise.resolve([]),
})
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
const bot = (sessionId: string, title: string) =>
  conversation(sessionId, {
    title,
    avatar: '05-rembrandt',
    instructions: `${title} rules`,
    agentRuntime: 'claude-code',
    runtimeId: 'runtime-1',
  })

const one = (botId: string) => [{ botId, title: 'Check the contract', prompt: 'Find it.' }]
const requestOf = async () => (await bergaRequests().findOne({ userId: USER }))!

/** What report_task records for a Task under a Bot, as the native tool does. */
async function report(
  taskId: string,
  botId: string,
  status: TaskStatus,
  summary: string,
  data?: Record<string, unknown>,
  at = new Date(),
) {
  const reportId = id()

  await taskReports().insertOne({
    _id: reportId,
    userId: USER,
    teamId: TEAM,
    sessionId: taskId,
    parentSessionId: botId,
    reportId,
    status,
    summary,
    ...(data ? { data } : {}),
    createdAt: at,
  })
  await agentConversations().updateOne(
    { sessionId: taskId },
    { $set: { taskReport: { id: reportId, status, summary, ...(data ? { data } : {}), at } } },
  )

  return reportId
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA step outcomes', () => {
  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
  })

  afterAll(async () => {
    for (const name of ['agent_conversations', 'agent_task_reports'])
      await db().collection(name).deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    Object.assign(bergaDispatchDeps, real)
    await closeDb()
  })

  beforeEach(async () => {
    for (const list of [turns, started]) list.length = 0
    for (const name of ['agent_conversations', 'agent_task_reports'])
      await db().collection(name).deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    await agentConversations().insertMany([
      conversation(BERGA, { title: 'BERGA', metadata: { source: 'agent.berga' } }),
      bot(INBOX, 'Inbox'),
      bot(AGENDA, 'Agenda'),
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
      stopThread: () => Promise.resolve(),
      pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
      releaseRoute: () => Promise.resolve(),
    })
  })

  test('an explicit done closes the step with an outcome, shows it to the owner and sends a short notice', async () => {
    await dispatchBerga(actor, 'done-explicit', one(INBOX))
    const step = (await requestOf()).steps[0]!
    const reportId = await report(step.sessionId, INBOX, 'done', 'Contract saved.', {
      outcome: 'done',
      evidence: 'Signed copy checked page 2.',
      remaining: 'Archive tomorrow.',
    })

    await deliverTaskReport(reportId)
    const doc = await requestOf()

    expect(doc.status).toBe('done')
    expect(doc.steps[0]).toMatchObject({
      status: 'done',
      outcome: {
        kind: 'done',
        summary: 'Contract saved.',
        evidence: 'Signed copy checked page 2.',
        remaining: 'Archive tomorrow.',
        reportId,
      },
    })
    const [listed] = await listBergaRequests(scope)

    expect(listed?.steps[0]).toMatchObject({
      status: 'done',
      outcome: {
        kind: 'done',
        summary: 'Contract saved.',
        evidence: 'Signed copy checked page 2.',
        remaining: 'Archive tomorrow.',
      },
    })
    expect(listed?.steps[0]?.held).toBeUndefined()
    expect(turns).toHaveLength(1)
    expect(turns[0]!.text).toContain('Contract saved.')
    expect(turns[0]!.text).toContain('"outcome":"done"')
    expect(turns[0]!.text).toContain('Detalhes do desfecho')
    expect(turns[0]!.text).not.toContain('Signed copy checked page 2.')
    expect(turns[0]!.text).not.toContain('Archive tomorrow.')
    const model = await listBergaOverviewRequests({ ...scope, sessionId: BERGA })

    expect(model.requests[0]?.steps[0]?.outcome).toMatchObject({
      kind: 'done',
      summary: 'Contract saved.',
    })
    expect(model.requests[0]?.steps[0]?.outcome?.evidence).toBeUndefined()
    expect(model.requests[0]?.steps[0]?.outcome?.remaining).toBeUndefined()
  })

  test.each([
    ['blocked', 'blocked'],
    ['incomplete', 'done'],
    ['handoff_needed', 'done'],
  ] as const)(
    'outcome %s closes as blocked and does not release the next step',
    async (kind, status) => {
      const view = await dispatchBerga(actor, `outcome-${kind}`, [
        ...one(INBOX),
        { botId: AGENDA, title: 'Next step', prompt: 'After it.', dependsOn: [0] },
      ])
      const step = (await bergaRequests().findOne({ _id: view.id }))!.steps[0]!
      const reportId = await report(step.sessionId, INBOX, status, 'Could not finish.', {
        outcome: kind,
        evidence: 'Checked the source.',
        remaining: 'Ask the owner to release the file.',
      })

      await deliverTaskReport(reportId)
      const doc = (await bergaRequests().findOne({ _id: view.id }))!

      expect(doc.steps[0]).toMatchObject({
        status: 'blocked',
        outcome: { kind, remaining: 'Ask the owner to release the file.' },
      })
      expect(doc.steps[1]?.status).toBe('skipped')
      expect(doc.status).toBe('failed')
      expect(started).toHaveLength(1)
      expect(turns).toHaveLength(1)
      expect(turns[0]!.text).toContain(`"outcome":"${kind}"`)
      expect(turns[0]!.text).toContain('"status":"blocked"')
    },
  )

  test('keeps an unverified completion in review until recovery reads verified evidence', async () => {
    const view = await dispatchBerga(actor, 'review-before-dependent', [
      ...one(INBOX),
      { botId: AGENDA, title: 'Send the quote', prompt: 'Use the checked prices.', dependsOn: [0] },
    ])
    const task = (await requestOf()).steps[0]!
    const reportId = await report(task.sessionId, INBOX, 'done', 'Price list saved.', {
      outcome: 'done',
      evidence: ' ',
    })

    await deliverTaskReport(reportId)
    await recoverBergaDispatch()
    let doc = (await bergaRequests().findOne({ _id: view.id }))!

    expect(doc.status).toBe('running')
    expect(doc.steps[0]).toMatchObject({ status: 'ready', reasonCode: 'missing_outcome', reportId })
    expect(doc.steps[0]!.finishedAt).toBeUndefined()
    expect(doc.steps[1]!.status).toBe('pending')
    const [listed] = await listBergaRequests(scope)

    expect(listed?.steps[1]?.blockedBy).toEqual([0])
    expect(started).toHaveLength(1)
    expect(turns).toHaveLength(0)

    const review = await report(task.sessionId, INBOX, 'ready', 'Still reviewing.')

    await deliverTaskReport(review)
    expect((await requestOf()).steps[0]).toMatchObject({
      status: 'ready',
      reasonCode: 'missing_outcome',
      reportId,
    })

    const verified = await report(
      task.sessionId,
      INBOX,
      'done',
      'Checked the quote against the list.',
      {
        outcome: 'done',
        evidence: 'Confirmed freight and unit prices on page 2.',
      },
    )

    await Promise.all([recoverBergaDispatch(), deliverTaskReport(verified)])
    doc = await requestOf()
    expect(doc.steps[0]).toMatchObject({ status: 'done', outcome: { reportId: verified } })
    expect(doc.steps[0]!.reasonCode).toBeUndefined()
    expect(doc.steps[1]!.status).toBe('running')
    expect(started).toHaveLength(2)
    expect(turns).toHaveLength(0)

    const next = await report(doc.steps[1]!.sessionId, AGENDA, 'done', 'Quote completed.', {
      outcome: 'done',
      evidence: 'Checked the sums.',
    })

    await Promise.all([deliverTaskReport(next), recoverBergaDispatch()])
    await recoverBergaDispatch()
    expect((await requestOf()).status).toBe('done')
    expect(turns).toHaveLength(1)
  })

  test.each([
    ['blocked', 'blocked', 'skipped', 'failed', 1],
    ['expiry', 'failed', 'skipped', 'failed', 1],
    ['stop', 'stopped', 'stopped', 'stopped', 0],
  ] as const)(
    'ends a review on %s without releasing its dependent',
    async (end, first, next, status, notices) => {
      const view = await dispatchBerga(actor, `review-${end}`, [
        ...one(INBOX),
        { botId: AGENDA, title: 'Dependent step', prompt: 'After the review.', dependsOn: [0] },
      ])
      const task = (await requestOf()).steps[0]!
      const missing = await report(task.sessionId, INBOX, 'done', 'The estimate is ready.')

      await deliverTaskReport(missing)
      if (end === 'blocked') {
        const blocked = await report(task.sessionId, INBOX, 'blocked', 'Missing freight quote.')

        await deliverTaskReport(blocked)
      } else if (end === 'expiry') {
        await bergaRequests().updateOne(
          { _id: view.id },
          { $set: { deadlineAt: new Date(Date.now() - 1000) } },
        )
        await recoverBergaDispatch()
      } else {
        await stopBerga(scope, view.id)
      }
      const doc = await requestOf()

      expect(doc.status).toBe(status)
      expect(doc.steps.map((step) => step.status)).toEqual([first, next])
      expect(doc.steps[0]!.reasonCode).toBeUndefined()
      expect(doc.steps[0]!.finishedAt).toBeInstanceOf(Date)
      expect(started).toHaveLength(1)
      expect(turns).toHaveLength(notices)

      if (end !== 'blocked') {
        const late = await report(task.sessionId, INBOX, 'done', 'Freight confirmed too late.', {
          outcome: 'done',
          evidence: 'Received the freight quote.',
        })

        await deliverTaskReport(late)
        expect((await requestOf()).status).toBe(status)
        expect(turns).toHaveLength(notices)
      }
    },
  )

  test('late waiting and verified completion cannot reopen an expired one-step review', async () => {
    const view = await dispatchBerga(actor, 'expired-review-late', one(INBOX))
    const task = (await requestOf()).steps[0]!
    const unverified = await report(task.sessionId, INBOX, 'done', 'The estimate is ready.')

    await deliverTaskReport(unverified)
    await bergaRequests().updateOne(
      { _id: view.id },
      { $set: { deadlineAt: new Date(Date.now() - 1000) } },
    )
    await recoverBergaDispatch()
    expect((await requestOf()).status).toBe('failed')
    expect(turns).toHaveLength(1)

    const waiting = await report(task.sessionId, INBOX, 'waiting', 'Waiting for confirmation.')

    await deliverTaskReport(waiting)
    expect((await requestOf()).steps[0]).toMatchObject({ status: 'failed', reportId: unverified })

    const done = await report(task.sessionId, INBOX, 'done', 'Freight confirmed too late.', {
      outcome: 'done',
      evidence: 'Received the freight quote.',
    })

    await deliverTaskReport(done)
    const after = await requestOf()

    expect(after.status).toBe('failed')
    expect(after.steps[0]).toMatchObject({ status: 'failed', reportId: unverified })
    expect(after.steps[0]!.outcome).toBeUndefined()
    expect(turns).toHaveLength(1)
  })

  test('a replay of the earlier unverified report is not held after a verified outcome', async () => {
    await dispatchBerga(actor, 'replay-unverified-after-outcome', one(INBOX))
    const task = (await requestOf()).steps[0]!
    const unverified = await report(
      task.sessionId,
      INBOX,
      'done',
      'Initial estimate.',
      undefined,
      new Date(Date.now() - 1000),
    )

    await recoverBergaDispatch()
    expect((await requestOf()).steps[0]).toMatchObject({
      reasonCode: 'missing_outcome',
      reportId: unverified,
    })
    const verified = await report(task.sessionId, INBOX, 'done', 'Estimate confirmed.', {
      outcome: 'done',
      evidence: 'Checked the freight quote.',
    })

    await deliverTaskReport(verified)
    await deliverTaskReport(unverified)
    const after = await requestOf()

    expect(after.status).toBe('done')
    expect(after.steps[0]!.outcome?.reportId).toBe(verified)
    expect(after.steps[0]!.heldReport).toBeUndefined()
    expect((await listBergaRequests(scope))[0]?.steps[0]?.held).toBeUndefined()
    expect(turns).toHaveLength(1)
  })

  test('an intentional ready report retains its current behavior', async () => {
    await dispatchBerga(actor, 'intentional-review', one(INBOX))
    const task = (await requestOf()).steps[0]!
    const intentional = await report(task.sessionId, INBOX, 'ready', 'Draft ready for the person.')

    await deliverTaskReport(intentional)
    const missing = await report(task.sessionId, INBOX, 'done', 'No evidence supplied.')

    await deliverTaskReport(missing)
    const doc = await requestOf()

    expect(doc.status).toBe('done')
    expect(doc.steps[0]).toMatchObject({ status: 'ready', reportId: intentional })
    expect(doc.steps[0]!.reasonCode).toBeUndefined()
    expect(turns).toHaveLength(1)
  })

  test('a step that stops talking without reporting never becomes done', async () => {
    await dispatchBerga(actor, 'quiet-never-done', one(INBOX))
    const task = (await requestOf()).steps[0]!
    const old = new Date(Date.now() - LIMITS.stallMs - 60_000)

    await agentConversations().updateOne(
      { sessionId: task.sessionId },
      { $set: { lastActiveAt: old } },
    )
    await bergaRequests().updateOne({ userId: USER }, { $set: { 'steps.0.startedAt': old } })
    const first = await requestOf()

    expect(await checkProgress(first, first.steps[0]!)).toBe(true)
    expect(started).toHaveLength(2)
    const retried = await requestOf()

    expect(retried.steps[0]).toMatchObject({ status: 'running' })
    expect(retried.steps[0]!.retriedAt).toBeInstanceOf(Date)
    await agentConversations().updateOne(
      { sessionId: task.sessionId },
      { $set: { lastActiveAt: old } },
    )
    await bergaRequests().updateOne(
      { userId: USER },
      { $set: { 'steps.0.startedAt': old, 'steps.0.retriedAt': old } },
    )
    const second = await requestOf()

    expect(await checkProgress(second, second.steps[0]!)).toBe(true)
    await recoverBergaDispatch()
    const doc = await requestOf()

    expect(doc.steps[0]).toMatchObject({
      status: 'failed',
      reasonCode: 'stalled_after_retry',
    })
    expect(doc.steps[0]!.outcome).toBeUndefined()
    expect(doc.status).toBe('failed')
    expect(turns).toHaveLength(1)
    expect(turns[0]!.text).not.toContain('"outcome":"done"')
  })

  test('the same report is idempotent; a different one is held and never reopens the step', async () => {
    await dispatchBerga(actor, 'held-report', one(INBOX))
    const task = (await requestOf()).steps[0]!
    const firstId = await report(task.sessionId, INBOX, 'done', 'First result.', {
      outcome: 'done',
      evidence: 'Evidence checked.',
      remaining: 'None.',
    })

    await deliverTaskReport(firstId)
    const done = await requestOf()
    const doneStep = done.steps[0]!

    expect(
      await ingestReport(done, doneStep, {
        id: firstId,
        status: 'done',
        summary: 'First result.',
        at: doneStep.reportedAt!,
        data: {
          outcome: 'done',
          evidence: 'Evidence checked.',
          remaining: 'None.',
        },
      }),
    ).toBe(false)
    let after = await requestOf()

    expect(after.steps[0]).toMatchObject({ status: 'done', outcome: { reportId: firstId } })
    expect(after.steps[0]!.heldReport).toBeUndefined()
    const secondId = id()
    const secondAt = new Date(after.steps[0]!.reportedAt!.getTime() + 1000)

    expect(
      await ingestReport(after, after.steps[0]!, {
        id: secondId,
        status: 'done',
        summary: 'Other result.',
        at: secondAt,
        data: { outcome: 'blocked', evidence: 'Other evidence.', remaining: 'Other next step.' },
      }),
    ).toBe(false)
    after = await requestOf()

    expect(after.steps[0]).toMatchObject({
      status: 'done',
      outcome: { kind: 'done', reportId: firstId, summary: 'First result.' },
      heldReport: {
        status: 'done',
        kind: 'blocked',
        summary: 'Other result.',
        reportId: secondId,
      },
    })
    expect(after.status).toBe('done')
    const [listed] = await listBergaRequests(scope)

    expect(listed?.steps[0]?.held).toBe(true)
    expect(listed?.steps[0]?.outcome?.kind).toBe('done')
    const thirdId = id()
    const thirdAt = new Date(secondAt.getTime() + 1000)

    expect(
      await ingestReport(after, after.steps[0]!, {
        id: thirdId,
        status: 'waiting',
        summary: 'Old question answered.',
        at: thirdAt,
      }),
    ).toBe(false)
    after = await requestOf()

    expect(after.steps[0]).toMatchObject({
      status: 'done',
      outcome: { kind: 'done', reportId: firstId },
      heldReport: { status: 'waiting', summary: 'Old question answered.', reportId: thirdId },
    })
    expect(after.status).toBe('done')
    expect(started).toHaveLength(1)
    expect(turns).toHaveLength(1)
  })

  test('a stopped or failed step refuses to close as done', async () => {
    const view = await dispatchBerga(actor, 'stopped-done', one(INBOX))

    await stopBerga(scope, view.id)
    const stoppedDoc = (await bergaRequests().findOne({ _id: view.id }))!

    expect(
      await ingestReport(stoppedDoc, stoppedDoc.steps[0]!, {
        id: id(),
        status: 'done',
        summary: 'Late report.',
        at: new Date(),
        data: { outcome: 'done', evidence: 'Checked.', remaining: '' },
      }),
    ).toBe(false)
    const stillStopped = (await bergaRequests().findOne({ _id: view.id }))!

    expect(stillStopped.steps[0]).toMatchObject({ status: 'stopped' })
    expect(stillStopped.steps[0]!.outcome).toBeUndefined()
    bergaDispatchDeps.startTurn = () => Promise.reject(new Error('The computer is offline.'))
    const failedView = await dispatchBerga(actor, 'failed-done', one(INBOX))
    const failed = (await bergaRequests().findOne({ _id: failedView.id }))!

    expect(failed.steps[0]!.status).toBe('failed')
    expect(
      await ingestReport(failed, failed.steps[0]!, {
        id: id(),
        status: 'done',
        summary: 'Late report.',
        at: new Date(),
        data: { outcome: 'done', evidence: 'Checked.', remaining: '' },
      }),
    ).toBe(false)
    const stillFailed = (await bergaRequests().findOne({ _id: failedView.id }))!

    expect(stillFailed.steps[0]!.status).toBe('failed')
    expect(stillFailed.steps[0]!.outcome).toBeUndefined()
  })

  test('with the switch off, reports and the notice behave as before', async () => {
    const switches = config.mexericaBergaOutcomes

    try {
      config.mexericaBergaOutcomes = false
      await dispatchBerga(actor, 'legacy-off', one(INBOX))
      const task = (await requestOf()).steps[0]!
      const firstId = await report(task.sessionId, INBOX, 'done', 'Plain done.')

      await deliverTaskReport(firstId)
      let doc = await requestOf()

      expect(doc.steps[0]).toMatchObject({ status: 'done', summary: 'Plain done.' })
      expect(doc.steps[0]!.outcome).toBeUndefined()
      expect(turns).toHaveLength(1)
      expect(turns[0]!.text).toContain('what each step delivered')
      expect(turns[0]!.text).not.toContain('Detalhes do desfecho')
      const secondId = id()
      const later = new Date(doc.steps[0]!.reportedAt!.getTime() + 1000)

      expect(
        await ingestReport(doc, doc.steps[0]!, {
          id: secondId,
          status: 'blocked',
          summary: 'Changed.',
          at: later,
          data: { outcome: 'blocked', evidence: 'Checked.', remaining: 'Next.' },
        }),
      ).toBe(true)
      doc = await requestOf()
      expect(doc.steps[0]).toMatchObject({ status: 'blocked', summary: 'Changed.' })
      expect(doc.steps[0]!.outcome).toBeUndefined()
      expect(doc.steps[0]!.heldReport).toBeUndefined()
    } finally {
      config.mexericaBergaOutcomes = switches
    }
  })
})
