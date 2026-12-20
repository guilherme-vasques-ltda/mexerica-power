// Workflows (MEP-1389) Bot tools against MongoDB: session-scoped reports, verdict snapshots and
// starting a run from the workflow's own conversation. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { defaultStageRunners, resetStageRunners, setStageRunners } from './ports'
import { createWorkflow, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'
import { STAGE_REPORT_TOOL, START_TOOL, workflowToolModule } from './tools'

import type { StageDef } from './policy'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const projectId = 'project-tools'
const sessionId = `wf-tools-${teamId}`
const otherSession = `${sessionId}-other`
const T0 = new Date('2026-12-20T12:00:00.000Z')
const later = (seconds: number) => new Date(T0.getTime() + seconds * 1000)

const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: 'Do the work',
})

const conversation = (id: string, project = projectId) => ({
  sessionId: id,
  teamId,
  userId,
  mexericaProjectId: project,
  title: id,
  firstMessage: 'hi',
  messageCount: 0,
  createdAt: T0,
  lastActiveAt: T0,
})

const ctx = (id = sessionId): PreviewToolContext => ({
  userId,
  teamId,
  sessionId: id,
  locale: 'en',
})

const create = (stages: StageDef[], extra: Record<string, unknown> = {}) =>
  createWorkflow(teamId, projectId, userId, { name: 'Tools', sessionId, stages, ...extra }, T0)

const start = (workflowId: ObjectId) =>
  startRun({ teamId, projectId, workflowId: workflowId.toHexString(), startedBy: userId }, T0)

type Result = { isError?: boolean; content: { text: string }[] }
const json = (result: unknown) =>
  JSON.parse((result as Result).content[0]!.text) as Record<string, unknown>

describe.skipIf(!process.env.TEST_MONGODB_URI)('workflow tools', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWorkflowIndexes()
  })
  beforeEach(async () => {
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await agentConversations().insertMany([conversation(sessionId), conversation(otherSession)])
    resetStageRunners()
  })
  afterAll(async () => {
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    resetStageRunners()
    await closeDb()
  })

  test('refuses a report from a conversation that is not the workflow session', async () => {
    const definition = await create([agent('step1'), agent('step2')])
    const run = await start(definition._id)
    const handlers = workflowToolModule(true).handlers(ctx(otherSession))

    setStageRunners({ ...defaultStageRunners, agentStep: () => Promise.resolve({ started: true }) })
    await sweepWorkflows(later(1))
    const pending = await workflowRuns().findOne({ _id: run._id })
    const result = (await handlers[STAGE_REPORT_TOOL]!({
      runId: run._id.toHexString(),
      effectKey: pending!.pendingEffectKey!,
      outcome: 'advance',
      summary: 'done',
    })) as Result

    expect(result.isError).toBe(true)
    expect(result.content[0]!.text).toContain('cannot report')
    const untouched = await workflowRuns().findOne({ _id: run._id })

    expect(untouched?.pendingEffectKey).toBe(pending!.pendingEffectKey)
    expect(untouched?.stageIndex).toBe(0)
  })

  test('stores the verdict on the run and keeps the previous one for changes', async () => {
    const definition = await create([agent('step1'), agent('step2')])
    const run = await start(definition._id)
    const handlers = workflowToolModule(true).handlers(ctx())

    setStageRunners({ ...defaultStageRunners, agentStep: () => Promise.resolve({ started: true }) })
    await sweepWorkflows(later(1))

    let pending = (await workflowRuns().findOne({ _id: run._id }))!

    await handlers[STAGE_REPORT_TOOL]!({
      runId: run._id.toHexString(),
      effectKey: pending.pendingEffectKey!,
      outcome: 'advance',
      summary: 'Checked.\n\n## Verdict\n- PR-1: OPEN - waiting for checks',
    })

    let saved = (await workflowRuns().findOne({ _id: run._id }))!

    expect(saved.stageIndex).toBe(1)
    expect(saved.lastVerdict).toMatchObject({
      parse: 'ok',
      outcome: 'OPEN',
      items: [{ item: 'PR-1', state: 'OPEN' }],
    })
    expect(saved.lastVerdict?.previous).toBeUndefined()
    await sweepWorkflows(later(2))
    pending = (await workflowRuns().findOne({ _id: run._id }))!
    await handlers[STAGE_REPORT_TOOL]!({
      runId: run._id.toHexString(),
      effectKey: pending.pendingEffectKey!,
      outcome: 'advance',
      summary: 'Merged.\n\n## Verdict\n- PR-1: MERGED - checks are green',
    })
    saved = (await workflowRuns().findOne({ _id: run._id }))!
    expect(saved.status).toBe('completed')
    expect(saved.lastVerdict).toMatchObject({
      parse: 'ok',
      outcome: 'MERGED',
      changes: [{ item: 'PR-1', from: 'OPEN', to: 'MERGED', kind: 'changed' }],
    })
    expect(saved.lastVerdict?.previous?.items).toEqual([
      { item: 'PR-1', state: 'OPEN', reason: 'waiting for checks' },
    ])
  })

  test('starts a run only from the workflow’s own conversation and project', async () => {
    const definition = await create([agent('step')])
    const allowed = await workflowToolModule(true).handlers(ctx())[START_TOOL]!({
      workflowId: definition._id.toHexString(),
      input: 'PR 12',
    })

    expect((allowed as Result).isError).toBeUndefined()
    const body = json(allowed)

    expect(body).toMatchObject({ workflowId: definition._id.toHexString(), status: 'queued' })
    const started = await workflowRuns().findOne({ _id: new ObjectId(String(body.runId)) })

    expect(started).toMatchObject({ input: 'PR 12', startedBy: userId, projectId })
    const refused = (await workflowToolModule(true).handlers(ctx(otherSession))[START_TOOL]!({
      workflowId: definition._id.toHexString(),
    })) as Result

    expect(refused.isError).toBe(true)
    expect(refused.content[0]!.text).toContain('cannot start')
  })
})
