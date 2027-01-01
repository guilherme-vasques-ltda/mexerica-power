import { createHmac, randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { createProjectRoutes } from '@/mexerica/projects/routes'
import { projects } from '@/mexerica/projects/store'
import { webhooksRoutes } from '@/routes/webhooks'

import { removeAccess, seedProject, seedTeam } from '../access-test-support'
import { resetStageRunners, setStageRunners } from '../ports'
import { presentRun, presentWorkflow } from '../present'
import { workflowStageRunners } from '../runners'
import { createWorkflow, pauseRun, resumeRun, startRun } from '../service'
import { setupWorkflowIndexes, workflowRuns, workflows } from '../store'
import { sweepWorkflows } from '../sweeper'
import { workflowToolModule } from '../tools'

import { CONFIRMATION_TYPE } from './model'

import type { ConfirmationNotice } from './model'
import type { WorkflowRun } from '../store'
import type { TeamAuthVariables } from '@/mexerica/projects/route-env'

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const projectId = '44444444-4444-4444-8444-444444444444'
const sessionId = `wf-follow-${teamId}`
const triggerId = new ObjectId()
const key = randomBytes(32).toString('hex')
const LINK = 'https://sign.example.com/envelope/482?token=fictional'
const INSTRUCTION = 'Sign the fictional order'
let start = Date.now() - 5000
const at = (offset: number) => new Date(start + offset)
let clock = 1000
let viewer = owner
let enabled = true

const hooks = new Hono().route('/webhooks', webhooksRoutes)
const app = new Hono<{ Variables: TeamAuthVariables }>()

app.use('*', async (c, next) => {
  c.set('teamId', teamId)
  c.set('userId', viewer)
  c.set('teamRole', 'EDITOR')
  await next()
})
app.route('/', createProjectRoutes({ now: () => at(clock), workflows: () => enabled }))
app.onError(errorHandler)

type Wait = Record<string, unknown> & { runId: string; status: string }

async function follow(as = owner, session = sessionId): Promise<Wait[]> {
  viewer = as
  const response = await app.request(`/confirmation-waits/${session}`)

  if (response.status !== 200) throw new Error(`follow answered ${response.status}`)

  return ((await response.json()) as { waits: Wait[] }).waits
}
const followed = async (run: WorkflowRun) =>
  (await follow()).find((row) => row.runId === run._id.toHexString())
const stored = async (run: WorkflowRun) => (await workflowRuns().findOne({ _id: run._id }))!

async function webhook(run: WorkflowRun, fields: Partial<ConfirmationNotice> = {}) {
  const raw = JSON.stringify({
    type: CONFIRMATION_TYPE,
    deliveryId: 'delivery',
    runId: run._id.toHexString(),
    request: run.confirmationRequest,
    stageKey: 'confirmation',
    attempt: 0,
    round: 0,
    event: 'order.signed',
    expiresAt: at(7_200_000).toISOString(),
    ...fields,
  })
  const signature = createHmac('sha256', key).update(raw).digest('hex')
  const response = await hooks.request(`/webhooks/${triggerId.toHexString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': `sha256=${signature}` },
    body: raw,
  })

  return ((await response.json()) as { reason: string }).reason
}

async function flowFor(timeoutMinutes = 60, instruction: string | undefined = INSTRUCTION) {
  return createWorkflow(teamId, projectId, owner, {
    name: 'Fictional signature',
    sessionId,
    maxConcurrentRuns: 10,
    stages: [
      {
        key: 'confirmation',
        kind: 'confirmation_wait',
        title: 'Signature',
        triggerId: triggerId.toHexString(),
        event: 'order.signed',
        timeoutMinutes,
        ...(instruction ? { instruction } : {}),
      },
      { key: 'finish', kind: 'notify', title: 'File the order', message: 'Filed' },
    ],
  })
}

async function runFor(
  request: string,
  extra: { confirmationLink?: string; startedBy?: string; askedByOthers?: true } = {},
  timeoutMinutes = 60,
) {
  const flow = await flowFor(timeoutMinutes)

  return startRun(
    {
      teamId,
      projectId,
      workflowId: flow._id.toHexString(),
      confirmationRequest: request,
      startedBy: owner,
      ...extra,
    },
    at(0),
  )
}

const flags = {
  workflows: config.mexericaWorkflows,
  confirmations: config.mexericaWorkflowConfirmations,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Following a confirmation in its chat', () => {
  beforeAll(async () => {
    config.mexericaWorkflows = true
    config.mexericaWorkflowConfirmations = true
    await connectDb()
    await setupWorkflowIndexes()
    await seedTeam(teamId, [owner, other])
    await seedProject(teamId, projectId, owner)
    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId: owner,
      generalAccess: 'none',
      mexericaProjectId: projectId,
      title: 'Workflow',
      firstMessage: '',
      messageCount: 0,
      createdAt: at(0),
      lastActiveAt: at(0),
    })
    await agentTriggers().insertOne({
      _id: triggerId,
      teamId,
      userId: owner,
      name: 'Signature portal',
      triggerType: 'webhook',
      webhookAuthMode: 'hmac',
      webhookSecret: key,
      messageTemplate: 'Unused',
      targetSessionId: sessionId,
      enabled: true,
      configRevision: 1,
      createdAt: at(0),
      updatedAt: at(0),
    })
    setStageRunners(workflowStageRunners())
  })
  beforeEach(async () => {
    start = Date.now() - 5000
    clock = 1000
    enabled = true
    await workflowRuns().deleteMany({ teamId })
    await workflows().deleteMany({ teamId })
  })
  afterAll(async () => {
    config.mexericaWorkflows = flags.workflows
    config.mexericaWorkflowConfirmations = flags.confirmations
    resetStageRunners()
    await agentTriggers().deleteOne({ _id: triggerId })
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteOne({ sessionId })
    await removeAccess(teamId)
    await closeDb()
  })

  test('the owner sees the wait with its instruction and link, and nobody else does', async () => {
    const run = await runFor('482', { confirmationLink: LINK })

    await sweepWorkflows(at(1000))
    const open = await stored(run)

    expect(await follow()).toEqual([
      {
        runId: run._id.toHexString(),
        projectId,
        stageTitle: 'Signature',
        workflowName: 'Fictional signature',
        source: 'Signature portal',
        instruction: INSTRUCTION,
        link: LINK,
        reference: '482',
        deadline: open.stageDeadlineAt!.toISOString(),
        status: 'waiting',
        nextStage: null,
      },
    ])
    expect(await follow(other)).toEqual([])
    const reader = { userId: other, canDecide: true }
    const flow = (await workflows().findOne({ _id: run.workflowId }))!
    const seen = JSON.stringify([presentRun(open, at(2000), reader), presentWorkflow(flow)])

    expect(seen).not.toContain('sign.example.com')
    expect(seen).not.toContain(INSTRUCTION)
    // Reading, which is all opening the link can cause on this server, changes nothing.
    await follow()
    expect(await stored(run)).toEqual(open)
  })

  test('works without a link and lists the closest deadline first', async () => {
    const later = await runFor('later', {}, 120)
    const sooner = await runFor('sooner', {}, 10)

    await sweepWorkflows(at(1000))
    const waits = await follow()

    expect(waits.map((row) => row.runId)).toEqual([
      sooner._id.toHexString(),
      later._id.toHexString(),
    ])
    expect(waits[0]!.link).toBeNull()
  })

  test.each([
    'http://sign.example.com/a',
    'https://ana:secret@sign.example.com/a',
    'https://localhost/a',
    'https://10.0.0.8/a',
    ['javascript', 'alert(1)'].join(':'),
    'not a link',
  ])('refuses the link %s', async (confirmationLink) => {
    await expect(runFor('482', { confirmationLink })).rejects.toMatchObject({
      code: 'invalid_confirmation_link',
    })
    expect(await workflowRuns().countDocuments({ teamId })).toBe(0)
  })

  test('only the owner’s own request may attach a link', async () => {
    for (const extra of [{ startedBy: other }, { askedByOthers: true as const }])
      await expect(runFor('482', { confirmationLink: LINK, ...extra })).rejects.toMatchObject({
        code: 'confirmation_link_owner_only',
      })
  })

  test('the Agent tool that starts the workflow takes the link and does not return it', async () => {
    const flow = await flowFor()
    const tool = workflowToolModule(true).handlers({
      teamId,
      userId: owner,
      sessionId,
      turnHuman: true,
    } as never).workflow_start!

    await agentMessages().insertOne({
      sessionId,
      userId: owner,
      messageId: 'link',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: `Start it, I sign at ${LINK}` }],
      createdAt: at(0),
    } as never)
    const result = await tool({
      workflowId: flow._id.toHexString(),
      input: '482',
      confirmationLink: LINK,
    })

    expect(JSON.stringify(result)).not.toContain('sign.example.com')
    expect((await workflowRuns().findOne({ teamId }))?.confirmationLink).toBe(LINK)
  })

  test('a turn no person wrote cannot attach a link', async () => {
    const flow = await flowFor()
    const tool = workflowToolModule(true).handlers({
      teamId,
      userId: owner,
      sessionId,
    } as never).workflow_start!

    await tool({ workflowId: flow._id.toHexString(), input: '482', confirmationLink: LINK })

    expect(await workflowRuns().countDocuments({ teamId })).toBe(0)
  })

  test('shows a signed confirmation as received once, then used, and names the next step only after it started', async () => {
    const run = await runFor('482', { confirmationLink: LINK })

    await sweepWorkflows(at(1000))
    expect(await webhook(run, { attempt: 1 })).toBe('closed_attempt')
    expect(await webhook(run, { deliveryId: 'stage', stageKey: 'finish' })).toBe('unavailable')
    expect((await followed(run))?.status).toBe('waiting')
    expect(await webhook(run, { deliveryId: 'good' })).toBe('received')
    expect(await webhook(run, { deliveryId: 'good' })).toBe('duplicate')
    expect((await followed(run))?.status).toBe('received')

    await sweepWorkflows(at(2000))
    expect(await stored(run)).toMatchObject({ stageIndex: 1, status: 'running' })
    expect(await followed(run)).toMatchObject({ status: 'used', nextStage: null, deadline: null })
    await sweepWorkflows(at(3000))
    expect(await followed(run)).toMatchObject({ status: 'used', nextStage: 'File the order' })
    clock = 25 * 60 * 60 * 1000
    expect(await follow()).toEqual([])
  })

  test('follows pause, resume and a late confirmation', async () => {
    const run = await runFor('482', {}, 1)

    await sweepWorkflows(at(1000))
    await pauseRun(teamId, run._id.toHexString(), at(1500), owner)
    expect((await followed(run))?.status).toBe('paused')
    await resumeRun(teamId, run._id.toHexString(), at(2000), owner)
    expect((await followed(run))?.status).toBe('waiting')
    await sweepWorkflows(at(3000))
    await sweepWorkflows(at(120_000))
    expect((await followed(run))?.status).toBe('expired')
    expect(await webhook(run, { deliveryId: 'late', round: 1 })).toBe('closed_attempt')
    expect((await followed(run))?.status).toBe('expired')
  })

  test('shows a confirmation that cannot be matched as under review', async () => {
    const run = await runFor('482')

    await sweepWorkflows(at(1000))
    expect(await webhook(run, { attempt: undefined, round: undefined })).toBe('needs_review')
    await sweepWorkflows(at(2000))
    expect((await followed(run))?.status).toBe('needs_review')
  })

  test('shows the wait in the owner’s private chat with the Agent, never in a shared one', async () => {
    const chat = `${sessionId}-chat`
    const room = { sessionId: chat }
    const run = await runFor('482', { confirmationLink: LINK })

    await sweepWorkflows(at(1000))
    await agentConversations().updateOne({ sessionId }, { $set: { avatar: '07-ada' } })
    await agentConversations().insertOne({
      sessionId: chat,
      teamId,
      userId: owner,
      kind: 'channel',
      agentSessionIds: [sessionId],
      generalAccess: 'none',
      title: '',
      firstMessage: '',
      messageCount: 0,
      createdAt: at(0),
      lastActiveAt: at(0),
    })
    try {
      const shown = await follow(owner, chat)

      expect(shown.map((row) => row.runId)).toEqual([run._id.toHexString()])
      expect(shown[0]!.link).toBe(LINK)
      expect(await follow(other, chat)).toEqual([])

      for (const shared of [
        { group: true as const },
        { participantIds: [other] },
        { public: true },
        { generalAccess: 'view' as const },
        { agentSessionIds: [sessionId, 'another-agent'] },
      ]) {
        const before = (await agentConversations().findOne(room))!

        await agentConversations().updateOne(room, { $set: shared })
        expect(await follow(owner, chat)).toEqual([])
        await agentConversations().replaceOne(room, before)
      }
    } finally {
      await agentConversations().updateOne({ sessionId }, { $unset: { avatar: '' } })
      await agentConversations().deleteOne(room)
    }
  })

  test('the card goes away with access, the link to the project or the switch', async () => {
    const run = await runFor('482', { confirmationLink: LINK })
    const room = { sessionId }
    const gone = async () => expect(await follow()).toEqual([])
    const team = { _id: new ObjectId(teamId), 'members.userId': new ObjectId(owner) }

    await sweepWorkflows(at(1000))
    expect(await follow()).toHaveLength(1)
    expect(await follow(owner, 'another-chat')).toEqual([])

    await agentConversations().updateOne(room, { $set: { archivedAt: at(1000) } })
    await gone()
    await agentConversations().updateOne(room, { $unset: { archivedAt: '' } })

    await agentConversations().updateOne(room, { $unset: { mexericaProjectId: '' } })
    await gone()
    await agentConversations().updateOne(room, { $set: { mexericaProjectId: projectId } })

    await projects().updateOne(
      { _id: projectId },
      { $set: { visibility: 'members', memberIds: [other], createdBy: other } },
    )
    await gone()
    await seedProject(teamId, projectId, owner)

    await teams().updateOne(team, { $set: { 'members.$.role': 'VIEWER' } })
    await gone()
    await teams().updateOne(team, { $set: { 'members.$.role': 'EDITOR' } })

    await workflows().updateOne({ _id: run.workflowId }, { $set: { enabled: false } })
    await gone()
    await workflows().updateOne({ _id: run.workflowId }, { $set: { enabled: true } })

    config.mexericaWorkflowConfirmations = false
    await gone()
    config.mexericaWorkflowConfirmations = true
    expect(await follow()).toHaveLength(1)
  })
})
