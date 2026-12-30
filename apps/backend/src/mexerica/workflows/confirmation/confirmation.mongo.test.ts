import { createHmac, randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { channelNoticeSender, withChannelPosts } from '@/lib/agent/channel-wake'
import { agentConversations, agentMessages, appendConversationMessages } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { lastMessagesOf } from '@/lib/agent/last-message'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { projects } from '@/mexerica/projects/store'
import { webhooksRoutes } from '@/routes/webhooks'

import { removeAccess, seedProject, seedTeam } from '../access-test-support'
import { setStageRunners, resetStageRunners } from '../ports'
import { presentLiveRun, presentRun } from '../present'
import { recover } from '../recovery'
import { workflowStageRunners } from '../runners'
import { cancelRun, createWorkflow, decide, pauseRun, resumeRun, startRun } from '../service'
import { setupWorkflowIndexes, workflowRuns, workflows } from '../store'
import { sweepWorkflows } from '../sweeper'

import { runConfirmationWait } from './advance'
import { deliverConfirmationDeadlines } from './deadline'
import { CONFIRMATION_TYPE } from './model'

import type { ConfirmationNotice } from './model'
import type { WorkflowRun } from '../store'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const teamId = new ObjectId().toHexString()
const foreignTeam = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const projectId = 'workflow-confirmation-' + teamId
const sessionId = 'wf-confirmation-' + teamId
const triggerId = new ObjectId()
const wrongTrigger = new ObjectId()
const foreignTrigger = new ObjectId()
const key = randomBytes(32).toString('hex')
let start = Date.now() - 5000
const at = (offset: number) => new Date(start + offset)
const status = (run: WorkflowRun) => workflowRuns().findOne({ _id: run._id })
const app = new Hono().route('/webhooks', webhooksRoutes)

app.onError((error, c) =>
  c.json(
    { code: error instanceof AppError ? error.code : 'internal' },
    error instanceof AppError && error.status === 401 ? 401 : 500,
  ),
)

async function webhook(
  run: WorkflowRun,
  fields: Partial<ConfirmationNotice>,
  id = triggerId,
  sign = true,
) {
  const raw = JSON.stringify({
    type: CONFIRMATION_TYPE,
    runId: run._id.toHexString(),
    request: '482',
    stageKey: 'confirmation',
    attempt: 0,
    round: 0,
    event: 'order.confirmed',
    expiresAt: at(3_600_000).toISOString(),
    ...fields,
  })
  const signature = createHmac('sha256', sign ? key : 'invalid-signing-key')
    .update(raw)
    .digest('hex')

  return app.request(`/webhooks/${id.toHexString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': `sha256=${signature}` },
    body: raw,
  })
}
const reason = async (response: Response) => ((await response.json()) as { reason: string }).reason

async function freshWorker(action: string) {
  const worker = Bun.spawn(
    [
      process.execPath,
      '--preload',
      './src/test-preload.ts',
      '-e',
      `
      import { connectDb, closeDb } from './src/lib/db.ts'
      import { setStageRunners } from './src/mexerica/workflows/ports.ts'
      import { workflowStageRunners } from './src/mexerica/workflows/runners.ts'
      import { deliverConfirmationDeadlines } from './src/mexerica/workflows/confirmation/deadline.ts'
      import { resumeRun } from './src/mexerica/workflows/service.ts'
      import { sweepWorkflows } from './src/mexerica/workflows/sweeper.ts'
      await connectDb()
      setStageRunners(workflowStageRunners())
      try {
        ${action}
      } finally {
        await closeDb()
      }
    `,
    ],
    { cwd: new URL('../../../../', import.meta.url).pathname, stderr: 'pipe', stdout: 'ignore' },
  )
  const [code, errors] = await Promise.all([worker.exited, new Response(worker.stderr).text()])

  expect(code, errors).toBe(0)
}

async function runFor(request: string, before = false, sendBack = false, timeoutMinutes = 1) {
  const notice = {
    key: 'notice',
    kind: 'notify',
    title: 'Prepare',
    message: 'Fictional order prepared',
  }
  const flow = await createWorkflow(
    teamId,
    projectId,
    userId,
    {
      name: 'Test confirmation flow',
      sessionId,
      maxConcurrentRuns: 10,
      stages: [
        ...(before ? [notice] : []),
        {
          key: 'confirmation',
          kind: 'confirmation_wait',
          title: 'Confirmation',
          triggerId: triggerId.toHexString(),
          event: 'order.confirmed',
          timeoutMinutes,
        },
        sendBack
          ? {
              key: 'approval',
              kind: 'human_approval',
              title: 'Review',
              prompt: 'Proceed?',
              onReject: 'confirmation',
            }
          : { ...notice, key: 'finish', title: 'Finish', message: 'Fictional order continued' },
      ],
    },
    at(0),
  )

  return startRun(
    {
      teamId,
      projectId,
      workflowId: flow._id.toHexString(),
      confirmationRequest: request,
      startedBy: userId,
    },
    at(0),
  )
}

async function noticeRoom(id: string, extra: Partial<AgentConversation>) {
  await agentConversations().insertOne({
    sessionId: id,
    teamId,
    userId,
    generalAccess: 'none',
    title: '',
    firstMessage: '',
    messageCount: 0,
    createdAt: at(0),
    lastActiveAt: at(0),
    ...extra,
  })
}

const noticeBerga = (id: string) =>
  noticeRoom(id, { title: 'Berga', metadata: { source: BERGA_SOURCE } })

async function withBotDeadline(check: (chatId: string, messageId: string) => Promise<void>) {
  const chatId = `${sessionId}-deadline-chat`

  await agentConversations().updateOne({ sessionId }, { $set: { avatar: '07-ada' } })
  await noticeRoom(chatId, { kind: 'channel', agentSessionIds: [sessionId] })
  try {
    const run = await runFor('482')

    await sweepWorkflows(at(1000))
    const open = (await status(run))!
    const deadline = open.stageDeadlineAt!
    const messageId = `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`

    await sweepWorkflows(deadline)
    await check(chatId, messageId)
  } finally {
    await agentMessages().deleteMany({ sessionId: chatId, userId })
    await agentConversations().deleteOne({ sessionId: chatId, userId })
    await agentConversations().updateOne({ sessionId }, { $unset: { avatar: '' } })
  }
}

const workflowFlags = {
  workflows: config.mexericaWorkflows,
  confirmations: config.mexericaWorkflowConfirmations,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Signed workflow confirmations in MongoDB', () => {
  beforeEach(() => {
    start = Date.now() - 5000
  })

  beforeAll(async () => {
    config.mexericaWorkflows = true
    config.mexericaWorkflowConfirmations = true
    await connectDb()
    await setupWorkflowIndexes()
    await seedTeam(teamId, [userId])
    await seedProject(teamId, projectId, userId)
    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId,
      generalAccess: 'none',
      mexericaProjectId: projectId,
      title: 'Workflow',
      firstMessage: '',
      messageCount: 0,
      createdAt: at(0),
      lastActiveAt: at(0),
    })
    const source: AgentTrigger = {
      teamId,
      userId,
      name: 'Synthetic source',
      triggerType: 'webhook',
      webhookAuthMode: 'hmac',
      webhookSecret: key,
      messageTemplate: 'Unused',
      targetSessionId: sessionId,
      enabled: true,
      configRevision: 1,
      createdAt: at(0),
      updatedAt: at(0),
    }

    await agentTriggers().insertMany([
      { ...source, _id: triggerId },
      { ...source, _id: wrongTrigger },
      { ...source, _id: foreignTrigger, teamId: foreignTeam },
    ])
    setStageRunners(workflowStageRunners())
  })
  afterAll(async () => {
    config.mexericaWorkflows = workflowFlags.workflows
    config.mexericaWorkflowConfirmations = workflowFlags.confirmations
    resetStageRunners()
    await agentTriggers().deleteMany({ _id: { $in: [triggerId, wrongTrigger, foreignTrigger] } })
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteOne({ sessionId })
    await removeAccess(teamId)
    await closeDb()
  })

  test('reopening the same request ignores the old notice and uses the new one once after reconnect', async () => {
    // A fresh worker can take a full minute to load the application in CI.
    const run = await runFor('482', false, false, 5)
    const other = await runFor('483')

    await sweepWorkflows(at(1000))
    await pauseRun(teamId, run._id.toHexString(), at(1500), userId)
    await closeDb()
    await freshWorker(
      `await resumeRun(${JSON.stringify(teamId)}, ${JSON.stringify(run._id.toHexString())}, new Date(${at(2000).getTime()}), ${JSON.stringify(userId)})`,
    )
    await connectDb()
    await sweepWorkflows(at(3000))
    const restarted = await status(run)

    expect(await reason(await webhook(run, { deliveryId: 'old' }))).toBe('closed_attempt')
    expect((await webhook(run, { deliveryId: 'invalid-signature' }, triggerId, false)).status).toBe(
      401,
    )
    expect(await reason(await webhook(run, { deliveryId: 'different-source' }, wrongTrigger))).toBe(
      'unavailable',
    )
    expect(await reason(await webhook(run, { deliveryId: 'different-team' }, foreignTrigger))).toBe(
      'unavailable',
    )
    expect(
      await reason(
        await webhook(run, { deliveryId: 'different-request', request: '483', round: 1 }),
      ),
    ).toBe('request_mismatch')
    expect(await reason(await webhook(other, { deliveryId: 'same-numeric-request' }))).toBe(
      'request_mismatch',
    )
    expect(
      await reason(
        await webhook(run, { deliveryId: 'expired', round: 1, expiresAt: at(1000).toISOString() }),
      ),
    ).toBe('expired')
    await sweepWorkflows(at(4000))
    expect(await status(run)).toMatchObject({
      stageIndex: 0,
      round: 1,
      stageDeadlineAt: restarted?.stageDeadlineAt,
    })

    const repeated = await Promise.all([
      webhook(run, { deliveryId: 'current', round: 1 }).then(reason),
      webhook(run, { deliveryId: 'current', round: 1 }).then(reason),
    ])

    expect(repeated.sort()).toEqual(['duplicate', 'received'])
    await closeDb()
    await freshWorker(`
      const acceptAt = new Date(${at(10_000).getTime()})
      const finishAt = new Date(${at(11_000).getTime()})
      await Promise.all([sweepWorkflows(acceptAt), sweepWorkflows(acceptAt)])
      await Promise.all([sweepWorkflows(finishAt), sweepWorkflows(finishAt)])
    `)
    await connectDb()
    const finished = (await status(run))!

    expect(finished.status).toBe('completed')
    expect(
      finished.history.filter(
        (row) => row.stageKey === 'confirmation' && row.outcome === 'advance',
      ),
    ).toHaveLength(1)
    expect(
      await agentMessages().countDocuments({
        sessionId,
        messageId: `workflow-notice:${run._id.toHexString()}:finish:0:r1`,
      }),
    ).toBe(1)
    expect(await status(other)).toMatchObject({ stageIndex: 0, status: 'running' })
    const view = presentRun(finished, at(12_000), { userId, canDecide: true })
    const history = view.confirmationHistory!

    expect(history).toContainEqual(expect.objectContaining({ round: 0, status: 'closed_attempt' }))
    expect(history).toContainEqual(
      expect.objectContaining({ round: 1, status: 'used', usedAt: at(10_000).toISOString() }),
    )
    expect(JSON.stringify(view)).not.toContain('different-request')
    await cancelRun(teamId, other._id.toHexString(), at(12_000), userId)
  })

  test('remembers an early signed delivery but never overrides a manual skip or cancel', async () => {
    const early = await runFor('482', true)

    expect(await reason(await webhook(early, { deliveryId: 'early' }))).toBe('received')
    await sweepWorkflows(at(1000))
    await sweepWorkflows(at(2000))
    expect(await status(early)).toMatchObject({ stageIndex: 2 })
    await sweepWorkflows(at(3000))

    const skipped = await runFor('482')

    await sweepWorkflows(at(4000))
    await sweepWorkflows(at(65_000))
    const timedOut = (await status(skipped))!

    expect(timedOut).toMatchObject({ status: 'paused', reason: 'confirmation_deadline' })
    await recover(
      teamId,
      skipped._id.toHexString(),
      userId,
      { choice: 'skip', version: timedOut.version },
      at(66_000),
    )
    expect(await reason(await webhook(skipped, { deliveryId: 'after-skip' }))).toBe(
      'closed_attempt',
    )
    expect((await status(skipped))?.setAside).toContainEqual(
      expect.objectContaining({ stageKey: 'confirmation', choice: 'skip' }),
    )

    const cancelled = await runFor('482')

    await cancelRun(teamId, cancelled._id.toHexString(), at(67_000), userId)
    expect(await reason(await webhook(cancelled, { deliveryId: 'after-cancel' }))).toBe(
      'closed_attempt',
    )
    expect(await status(cancelled)).toMatchObject({ status: 'cancelled', stageIndex: 0 })
  })

  test('a deadline queues its own notice atomically and a restarted worker informs the owner once', async () => {
    const run = await runFor('482')
    const confirmed = await runFor('483')
    const cancelled = await runFor('cancelled')

    await sweepWorkflows(at(1000))
    expect(
      await reason(
        await webhook(confirmed, {
          deliveryId: 'deadline-test-483',
          request: '483',
        }),
      ),
    ).toBe('received')
    await cancelRun(teamId, cancelled._id.toHexString(), at(2000), userId)
    await sweepWorkflows(at(3000))
    const open = (await status(run))!
    const stage = open.definitionSnapshot.stages[open.stageIndex]

    if (stage?.kind !== 'confirmation_wait') throw new Error('Expected a confirmation wait')
    const deadline = open.stageDeadlineAt!
    const id = `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`
    const notice = { sessionId, userId, messageId: id }

    await deliverConfirmationDeadlines(new Date(deadline.getTime() - 1))
    expect(await agentMessages().countDocuments(notice)).toBe(0)
    expect(
      (
        await Promise.all([
          runConfirmationWait(open, stage, deadline),
          runConfirmationWait(open, stage, deadline),
        ])
      ).filter(Boolean),
    ).toHaveLength(1)
    expect(await status(run)).toMatchObject({
      status: 'paused',
      reason: 'confirmation_deadline',
      confirmationDeadlineNotices: [
        { key: open.idempotencyKey, stageKey: stage.key, at: deadline },
      ],
    })
    expect(await agentMessages().countDocuments(notice)).toBe(0)
    expect((await status(confirmed))?.confirmationDeadlineNotices).toBeUndefined()
    expect((await status(cancelled))?.confirmationDeadlineNotices).toBeUndefined()

    await closeDb()
    await freshWorker(`
      const afterRestart = new Date(${deadline.getTime() + 1})
      const noPush = () => {}
      await Promise.all([
        deliverConfirmationDeadlines(afterRestart, noPush),
        deliverConfirmationDeadlines(afterRestart, noPush),
      ])
      await deliverConfirmationDeadlines(afterRestart, noPush)
    `)
    await connectDb()
    const messages = await agentMessages().find(notice).toArray()

    expect(messages).toHaveLength(1)
    const delivered = JSON.stringify(messages[0]?.parts ?? [])

    expect(delivered).toContain('The confirmation deadline passed')
    expect(delivered).not.toContain('482')
    expect((await status(run))?.confirmationDeadlineNotices).toEqual([])

    const resumeAt = new Date(deadline.getTime() + 2)

    await resumeRun(teamId, run._id.toHexString(), resumeAt, userId)
    expect(await status(run)).toMatchObject({ status: 'queued', round: 1 })
    await sweepWorkflows(resumeAt)
    const reopened = (await status(run))!

    expect(reopened).toMatchObject({ status: 'running', round: 1 })
    expect(reopened.idempotencyKey).not.toBe(open.idempotencyKey)
    const reopenedDeadline = reopened.stageDeadlineAt!

    expect(await runConfirmationWait(reopened, stage, reopenedDeadline)).toBe(true)
    const pushRecipients: string[][] = []
    const recordPush = (ids: string[]) => pushRecipients.push(ids)

    await Promise.all([
      deliverConfirmationDeadlines(reopenedDeadline, recordPush),
      deliverConfirmationDeadlines(reopenedDeadline, recordPush),
    ])
    expect(pushRecipients).toEqual([[userId]])
    expect(await agentMessages().countDocuments(notice)).toBe(1)
    expect(
      await agentMessages().countDocuments({
        sessionId,
        userId,
        messageId: `workflow-confirmation-deadline:${teamId}:${reopened.idempotencyKey}`,
      }),
    ).toBe(1)
    await cancelRun(teamId, run._id.toHexString(), new Date(reopenedDeadline.getTime() + 1), userId)
  })

  test('cancel or resume discards a pending notice for the closed attempt', async () => {
    const runs = await Promise.all([runFor('482'), runFor('483')])

    await sweepWorkflows(at(1000))
    const deadline = at(62_000)
    const messageIds: string[] = []

    for (const run of runs) {
      const open = (await status(run))!
      const stage = open.definitionSnapshot.stages[open.stageIndex]

      if (stage?.kind !== 'confirmation_wait') throw new Error('Expected a confirmation wait')
      expect(await runConfirmationWait(open, stage, deadline)).toBe(true)
      expect((await status(run))?.confirmationDeadlineNotices).toHaveLength(1)
      messageIds.push(`workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`)
    }
    const decidedAt = new Date(deadline.getTime() + 1)
    const [cancelled, resumed] = runs

    await cancelRun(teamId, cancelled._id.toHexString(), decidedAt, userId)
    await resumeRun(teamId, resumed._id.toHexString(), decidedAt, userId)
    const recipients: string[] = []

    await deliverConfirmationDeadlines(decidedAt, (ids) => recipients.push(...ids))
    expect(recipients).toEqual([])
    expect(
      await agentMessages().countDocuments({ sessionId, messageId: { $in: messageIds } }),
    ).toBe(0)
    expect((await status(cancelled))?.confirmationDeadlineNotices).toBeUndefined()
    expect((await status(resumed))?.confirmationDeadlineNotices).toBeUndefined()
    expect(await status(cancelled)).toMatchObject({ status: 'cancelled' })
    expect(await status(resumed)).toMatchObject({ status: 'queued', round: 1 })
    await cancelRun(teamId, resumed._id.toHexString(), decidedAt, userId)
  })

  test('an earlier receipt from a superseded source revision cannot hide its valid replacement', async () => {
    const rotated = await runFor('482')

    await sweepWorkflows(at(1000))
    expect(await reason(await webhook(rotated, { deliveryId: 'before-source-edit' }))).toBe(
      'received',
    )
    await agentTriggers().updateOne({ _id: triggerId }, { $inc: { configRevision: 1 } })
    expect(await reason(await webhook(rotated, { deliveryId: 'after-source-edit' }))).toBe(
      'received',
    )
    await sweepWorkflows(at(10_000))
    const advanced = (await status(rotated))!
    const receipts = advanced.confirmationReceipts ?? []

    expect(advanced.stageIndex).toBe(1)
    expect(receipts.map(({ deliveryId, status }) => [deliveryId, status])).toEqual([
      ['before-source-edit', 'received'],
      ['after-source-edit', 'used'],
    ])
    await cancelRun(teamId, rotated._id.toHexString(), at(11_000), userId)
  })

  test('an early notice expiring before the wait started does not enter the received state', async () => {
    const early = await runFor('482', true)
    const expiry = new Date(Date.now() + 10_000)

    expect(
      await reason(
        await webhook(early, { deliveryId: 'early-short-lived', expiresAt: expiry.toISOString() }),
      ),
    ).toBe('received')
    await sweepWorkflows(new Date(expiry.getTime() + 1))
    const waiting = (await status(early))!
    const view = presentRun(waiting, new Date(expiry.getTime() + 1), { userId, canDecide: true })

    expect(view.confirmationWait?.status).toBe('waiting')
    await cancelRun(teamId, early._id.toHexString(), new Date(expiry.getTime() + 2), userId)
  })

  test('a deadline starts at the actual wait, and losing project access blocks use of a saved notice', async () => {
    const queued = await runFor('482')
    const before = new Date(Date.now() - 1000)

    // A queued record can hold a preliminary deadline written at enqueue time.
    await workflowRuns().updateOne({ _id: queued._id }, { $set: { stageDeadlineAt: before } })
    expect(
      await reason(await webhook(queued, { deliveryId: 'held-beyond-preliminary-deadline' })),
    ).toBe('received')
    await agentConversations().updateOne({ sessionId }, { $unset: { mexericaProjectId: '' } })
    try {
      expect(await reason(await webhook(queued, { deliveryId: 'lost-project' }))).toBe(
        'unavailable',
      )
      await sweepWorkflows(at(1000))
      expect(await status(queued)).toMatchObject({ stageIndex: 0, status: 'running' })
      expect(
        (await status(queued))?.confirmationReceipts?.some((row) => row.status === 'used'),
      ).toBe(false)
    } finally {
      await agentConversations().updateOne(
        { sessionId },
        { $set: { mexericaProjectId: projectId } },
      )
      await cancelRun(teamId, queued._id.toHexString(), at(2000), userId)
    }
  })

  test('an ambiguous notice pauses for review and a deliberate retry creates a different attempt', async () => {
    const run = await runFor('482')

    await sweepWorkflows(at(1000))
    expect(
      await reason(
        await webhook(run, { deliveryId: 'missing-attempt', attempt: undefined, round: undefined }),
      ),
    ).toBe('needs_review')
    await sweepWorkflows(at(2000))
    const paused = (await status(run))!

    expect(paused).toMatchObject({
      status: 'paused',
      reason: 'confirmation_needs_review',
      stageIndex: 0,
    })
    expect(presentRun(paused, at(2000), { userId, canDecide: true })).toMatchObject({
      confirmationRequest: '482',
      confirmationWait: { status: 'needs_review', canSkip: true },
    })
    await resumeRun(teamId, run._id.toHexString(), at(3000), userId)
    await sweepWorkflows(at(4000))
    const retried = (await status(run))!

    expect(retried).toMatchObject({ status: 'running', round: 1, stageIndex: 0 })
    expect(
      presentRun(retried, at(4000), { userId, canDecide: true }).confirmationWait?.status,
    ).toBe('waiting')
    await cancelRun(teamId, run._id.toHexString(), at(5000), userId)
  })

  test('rejecting an approval after a skipped wait opens a new round', async () => {
    const run = await runFor('482', false, true)
    const runId = run._id.toHexString()

    await sweepWorkflows(at(1000))
    expect(
      await reason(await webhook(run, { deliveryId: 'ambiguous-before-skip', attempt: undefined })),
    ).toBe('needs_review')
    const paused = await pauseRun(teamId, runId, at(2000), userId)

    await recover(teamId, runId, userId, { choice: 'skip', version: paused.version }, at(3000))
    expect(await status(run)).toMatchObject({ stageIndex: 1, status: 'waiting_approval' })
    await decide(teamId, runId, userId, 'reject', true, at(4000))
    await sweepWorkflows(at(5000))
    expect(await status(run)).toMatchObject({
      stageIndex: 0,
      status: 'running',
      attempt: 0,
      round: 1,
    })
    expect(await reason(await webhook(run, { deliveryId: 'late-exact' }))).toBe('closed_attempt')
    expect(
      await reason(await webhook(run, { deliveryId: 'late-partial', attempt: undefined })),
    ).toBe('closed_attempt')
    expect(await reason(await webhook(run, { deliveryId: 'new-exact', round: 1 }))).toBe('received')
    await sweepWorkflows(at(30_000))
    expect(await status(run)).toMatchObject({ stageIndex: 1, status: 'waiting_approval', round: 1 })
    await cancelRun(teamId, runId, at(31_000), userId)
  })

  test('a source change removes the received state and invalidates ambiguous receipts', async () => {
    const exact = await runFor('482')
    const ambiguous = await runFor('482')
    const viewer = { userId, canDecide: true }

    await sweepWorkflows(at(1000))
    expect(await reason(await webhook(exact, { deliveryId: 'rotated-exact' }))).toBe('received')
    expect(
      (await presentLiveRun((await status(exact))!, at(2000), viewer)).confirmationWait?.status,
    ).toBe('received')
    expect(
      await reason(
        await webhook(ambiguous, { deliveryId: 'rotated-ambiguous', attempt: undefined }),
      ),
    ).toBe('needs_review')
    await agentTriggers().updateOne({ _id: triggerId }, { $inc: { configRevision: 1 } })
    expect(
      (await presentLiveRun((await status(exact))!, at(3000), viewer)).confirmationWait?.status,
    ).toBe('waiting')
    expect(
      (await presentLiveRun((await status(ambiguous))!, at(3000), viewer)).confirmationWait?.status,
    ).toBe('waiting')
    await sweepWorkflows(at(30_000))
    for (const row of [exact, ambiguous]) {
      expect(await status(row)).toMatchObject({ status: 'running', stageIndex: 0 })
      await cancelRun(teamId, row._id.toHexString(), at(31_000), userId)
    }
  })

  test('an ambiguous notice that expires before review leaves the run waiting', async () => {
    const run = await runFor('482')
    const expiry = new Date(Date.now() + 2000)

    await sweepWorkflows(at(1000))
    expect(
      await reason(
        await webhook(run, {
          deliveryId: 'expired-ambiguous',
          attempt: undefined,
          expiresAt: expiry.toISOString(),
        }),
      ),
    ).toBe('needs_review')
    const after = new Date(expiry.getTime() + 1)

    expect(
      (await presentLiveRun((await status(run))!, after, { userId, canDecide: true }))
        .confirmationWait?.status,
    ).toBe('waiting')
    await sweepWorkflows(after)
    expect(await status(run)).toMatchObject({ status: 'running', stageIndex: 0 })
    await cancelRun(teamId, run._id.toHexString(), after, userId)
  })

  test('an owner who loses team access after the deadline receives no notice', async () => {
    const run = await runFor('482')

    await sweepWorkflows(at(1000))
    const open = (await status(run))!
    const stage = open.definitionSnapshot.stages[open.stageIndex]

    if (stage?.kind !== 'confirmation_wait') throw new Error('Expected a confirmation wait')
    const deadline = open.stageDeadlineAt!

    expect(await runConfirmationWait(open, stage, deadline)).toBe(true)
    const team = await teams().findOneAndDelete({ _id: new ObjectId(teamId) })

    if (!team) throw new Error('Expected a workflow team')
    try {
      const recipients: string[] = []

      await deliverConfirmationDeadlines(deadline, (ids) => recipients.push(...ids))
      expect(recipients).toEqual([])
      expect(
        await agentMessages().countDocuments({
          sessionId,
          userId,
          messageId: `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`,
        }),
      ).toBe(0)
      expect((await status(run))?.confirmationDeadlineNotices).toEqual([])
      expect((await status(run))?.status).toBe('paused')
    } finally {
      await teams().insertOne(team)
    }
  })

  test('a shared conversation delivers the deadline only to the owner’s private Berga', async () => {
    const run = await runFor('482')
    const privateId = `${sessionId}-private`

    await sweepWorkflows(at(1000))
    const open = (await status(run))!
    const stage = open.definitionSnapshot.stages[open.stageIndex]

    if (stage?.kind !== 'confirmation_wait') throw new Error('Expected a confirmation wait')
    const deadline = open.stageDeadlineAt!
    const messageId = `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`

    expect(await runConfirmationWait(open, stage, deadline)).toBe(true)
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'view' } })
    try {
      await deliverConfirmationDeadlines(deadline, () => {})
      expect(await agentMessages().countDocuments({ userId, messageId })).toBe(0)
      const queued = (await status(run))?.confirmationDeadlineNotices?.[0]

      expect(queued?.at.getTime()).toBeGreaterThan(deadline.getTime())
      await agentConversations().insertOne({
        sessionId: privateId,
        teamId,
        userId,
        generalAccess: 'none',
        title: 'Berga',
        metadata: { source: BERGA_SOURCE },
        firstMessage: '',
        messageCount: 0,
        createdAt: at(0),
        lastActiveAt: at(0),
      })
      await deliverConfirmationDeadlines(queued!.at, () => {})
      expect(await agentMessages().countDocuments({ sessionId, userId, messageId })).toBe(0)
      expect(
        await agentMessages().countDocuments({ sessionId: privateId, userId, messageId }),
      ).toBe(1)
      await cancelRun(teamId, run._id.toHexString(), new Date(queued!.at.getTime() + 1), userId)
    } finally {
      await agentMessages().deleteMany({ sessionId: privateId, userId })
      await agentConversations().deleteOne({ sessionId: privateId, userId })
      await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'none' } })
    }
  })

  test('a workflow on a Bot delivers the deadline once in its owner’s chat, not the Bot session', async () => {
    const chatId = `${sessionId}-bot-chat`

    await agentConversations().updateOne({ sessionId }, { $set: { avatar: '07-ada' } })
    await noticeRoom(chatId, {
      kind: 'channel',
      agentSessionIds: [sessionId],
      activitySeq: 1,
      readSeq: 1,
    })
    try {
      const run = await runFor('482')
      const chat = async () => (await agentConversations().findOne({ sessionId: chatId }))!

      await appendConversationMessages({
        sessionId: chatId,
        teamId,
        userId,
        messages: [{ id: 'owner-message', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }],
      })
      expect(await lastMessagesOf([await chat()], userId)).toMatchObject([{ text: 'Hello' }])
      await sweepWorkflows(at(1000))
      const open = (await status(run))!
      const stage = open.definitionSnapshot.stages[open.stageIndex]

      if (stage?.kind !== 'confirmation_wait') throw new Error('Expected a confirmation wait')
      const deadline = open.stageDeadlineAt!
      const messageId = `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`
      const destinations: string[] = []
      const deliver = () =>
        deliverConfirmationDeadlines(deadline, (_ids, push) => destinations.push(push.sessionId))

      expect(await runConfirmationWait(open, stage, deadline)).toBe(true)
      await Promise.all([deliver(), deliver()])
      const stored = await agentMessages().find({ userId, messageId }).toArray()

      expect(stored.map((row) => row.sessionId)).toEqual([chatId])
      expect(destinations).toEqual([chatId])
      const updated = await chat()

      expect(updated).toMatchObject({
        messageCount: 2,
        activitySeq: 2,
        readSeq: 1,
      })
      expect(await lastMessagesOf([updated], userId)).toMatchObject([
        { text: expect.stringContaining('The confirmation deadline passed') },
      ])
      expect((await status(run))?.confirmationDeadlineNotices).toEqual([])
    } finally {
      await agentMessages().deleteMany({ sessionId: chatId, userId })
      await agentConversations().deleteOne({ sessionId: chatId, userId })
      await agentConversations().updateOne({ sessionId }, { $unset: { avatar: '' } })
    }
  })

  test('a Bot without a private chat waits for Berga instead of posting in a shared chat', async () => {
    const chatId = `${sessionId}-shared-bot-chat`
    const bergaId = `${sessionId}-bot-berga`

    await agentConversations().updateOne({ sessionId }, { $set: { avatar: '07-ada' } })
    await noticeRoom(chatId, {
      kind: 'channel',
      agentSessionIds: [sessionId],
      participantIds: [foreignTeam],
    })
    try {
      const run = await runFor('482')

      await sweepWorkflows(at(1000))
      const open = (await status(run))!
      const deadline = open.stageDeadlineAt!
      const messageId = `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`

      await sweepWorkflows(deadline)
      expect(await agentMessages().countDocuments({ userId, messageId })).toBe(0)
      const queued = (await status(run))?.confirmationDeadlineNotices?.[0]

      expect(queued?.at.getTime()).toBeGreaterThan(deadline.getTime())
      await noticeBerga(bergaId)
      await deliverConfirmationDeadlines(queued!.at, () => {})
      const stored = await agentMessages().find({ userId, messageId }).toArray()

      expect(stored.map((row) => row.sessionId)).toEqual([bergaId])
      expect((await status(run))?.confirmationDeadlineNotices).toEqual([])
    } finally {
      await agentMessages().deleteMany({ sessionId: { $in: [chatId, bergaId] }, userId })
      await agentConversations().deleteMany({ sessionId: { $in: [chatId, bergaId] }, userId })
      await agentConversations().updateOne({ sessionId }, { $unset: { avatar: '' } })
    }
  })

  test.each([
    ['retained', true],
    ['revoked', false],
  ] as const)(
    'an archived workflow conversation goes to Berga only with project access (%s)',
    async (_case, hasAccess) => {
      const run = await runFor('482')
      const bergaId = `${sessionId}-archived-berga`

      await noticeBerga(bergaId)
      try {
        await sweepWorkflows(at(1000))
        const open = (await status(run))!
        const deadline = open.stageDeadlineAt!
        const messageId = `workflow-confirmation-deadline:${teamId}:${open.idempotencyKey}`

        expect(open.status).toBe('running')
        await agentConversations().updateOne({ sessionId }, { $set: { archivedAt: at(2000) } })
        if (!hasAccess) {
          await projects().updateOne(
            { _id: projectId, teamId },
            { $set: { visibility: 'private', createdBy: foreignTeam } },
          )
        }
        await sweepWorkflows(deadline)
        expect(await status(run)).toMatchObject({
          status: 'paused',
          reason: 'confirmation_deadline',
          confirmationDeadlineNotices: [],
        })
        const stored = await agentMessages().find({ userId, messageId }).toArray()

        expect(stored.map((row) => row.sessionId)).toEqual(hasAccess ? [bergaId] : [])
      } finally {
        await projects().updateOne(
          { _id: projectId, teamId },
          { $set: { visibility: 'team', createdBy: userId } },
        )
        await agentMessages().deleteMany({ sessionId: bergaId, userId })
        await agentConversations().deleteOne({ sessionId: bergaId, userId })
        await agentConversations().updateOne({ sessionId }, { $unset: { archivedAt: '' } })
      }
    },
  )

  test('the Bot chat keeps the full deadline as a record released apps can render', async () => {
    await withBotDeadline(async (chatId, messageId) => {
      const notice = await agentMessages().findOne({ sessionId: chatId, userId, messageId })

      expect(notice).toMatchObject({
        role: 'user',
        metadata: { sender: { type: 'system', id: 'nuphos:chat', displayName: 'Mexerica' } },
        parts: [
          {
            type: 'text',
            text: 'The confirmation deadline passed. Review the run to decide how to continue.\n\nConfirmation',
          },
        ],
      })
    })
  })

  test('the Bot has no request to answer until a person posts, and reads that post only once', async () => {
    await withBotDeadline(async (chatId) => {
      const readWake = () =>
        withChannelPosts(sessionId, userId, [
          {
            source: 'agent.resource',
            metadata: channelNoticeSender(teamId, { sessionId: chatId }, 'Agent'),
            renderedText: '',
          },
        ])

      expect((await readWake()).messages).toEqual([])
      await appendConversationMessages({
        sessionId: chatId,
        userId,
        teamId,
        messages: [
          {
            id: 'follow-up',
            role: 'user',
            parts: [{ type: 'text', text: 'Please check the order.' }],
            metadata: {
              version: 1,
              sender: { type: 'user', id: userId, displayName: 'Owner' },
              source: 'nuphos',
              sentAt: at(62_000).toISOString(),
            },
          },
        ],
      })
      const turn = await readWake()

      expect(turn.messages).toHaveLength(1)
      expect(turn.messages[0]?.renderedText).toContain('Please check the order.')
      expect(turn.messages[0]?.renderedText).not.toContain('The confirmation deadline passed')
      await turn.markRead()
      expect((await readWake()).messages).toEqual([])
    })
  })
})
