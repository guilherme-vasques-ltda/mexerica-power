// Workflows (MEP-1389) Bot tools against MongoDB: session-scoped reports, verdict snapshots and
// starting a run from the workflow's own conversation. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { closeDb, connectDb } from '@/lib/db'
import { projects } from '@/mexerica/projects/store'

import { removeAccess, seedProject, seedTeam } from './access-test-support'
import { saveWorkflowDraft } from './library'
import { libraryToolModule, WORKFLOW_DRAFT, WORKFLOW_LIST } from './library-tools'
import { setWorkflowEnabled } from './management'
import { defaultStageRunners, resetStageRunners, setStageRunners } from './ports'
import { createWorkflow, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'
import { STAGE_REPORT_TOOL, START_TOOL, workflowToolModule } from './tools'

import type { StageDef } from './policy'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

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
    await seedTeam(teamId, [userId])
    await seedProject(teamId, projectId, userId)
  })
  beforeEach(async () => {
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentTokenUsage().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await agentConversations().insertMany([conversation(sessionId), conversation(otherSession)])
    resetStageRunners()
  })
  afterAll(async () => {
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentTokenUsage().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await removeAccess(teamId)
    resetStageRunners()
    await closeDb()
  })

  test('library tool validates step lists and saves only a disabled private draft on a human turn', async () => {
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'none' } })
    const draft = {
      name: 'Friday report',
      steps: [
        { kind: 'agent_step', title: 'Count', instructions: 'Count the items' },
        { kind: 'human_approval', title: 'Review', prompt: 'Ready?' },
      ],
    }
    const handles = libraryToolModule().handlers({ ...ctx(), turnHuman: true })
    const save = handles[WORKFLOW_DRAFT]!

    expect(await save(draft)).toMatchObject({ isError: true })
    await projects().updateOne({ _id: projectId, teamId }, { $set: { visibility: 'private' } })
    try {
      expect(await save({ ...draft, steps: [] })).toMatchObject({ isError: true })
      expect(await libraryToolModule().handlers(ctx())[WORKFLOW_DRAFT]!(draft)).toMatchObject({
        isError: true,
      })
      expect(json(await save(draft))).toMatchObject({ enabled: false, name: draft.name })
      expect(await workflows().countDocuments({ teamId })).toBe(1)
      expect(await workflowRuns().countDocuments({ teamId })).toBe(0)
      expect(json(await handles[WORKFLOW_LIST]!({}))).toMatchObject({ workflows: [] })
      await workflows().updateOne({ teamId }, { $set: { enabled: true } })
      const list = () => handles[WORKFLOW_LIST]!({})

      expect(json(await list())).toMatchObject({
        workflows: [{ requiresConfirmationReference: false }],
      })
      await workflows().updateOne(
        { teamId },
        {
          $push: {
            stages: {
              key: 'confirmation',
              kind: 'confirmation_wait',
              title: 'Confirmation',
              triggerId: new ObjectId().toHexString(),
              event: 'order.confirmed',
              timeoutMinutes: 1,
            },
          },
        },
      )
      expect(json(await list())).toMatchObject({
        workflows: [{ requiresConfirmationReference: true }],
      })
      await agentConversations().updateOne({ sessionId }, { $set: { participantIds: ['other'] } })
      expect(await handles[WORKFLOW_LIST]!({})).toMatchObject({ isError: true })
      expect(await save(draft)).toMatchObject({ isError: true })
    } finally {
      await projects().updateOne({ _id: projectId, teamId }, { $set: { visibility: 'team' } })
    }
  })

  test('a listed version cannot start different steps after editing and reactivation', async () => {
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'none' } })
    const definition = await create([agent('old')])
    const workflowId = definition._id.toHexString()
    const handlers = libraryToolModule().handlers(ctx())
    const list = async () => json(await handlers[WORKFLOW_LIST]!({})).workflows
    const launch = workflowToolModule(true).handlers(ctx())[START_TOOL]!

    expect(await list()).toMatchObject([{ id: workflowId, revision: 1 }])
    const edited = await saveWorkflowDraft(
      teamId,
      projectId,
      workflowId,
      userId,
      {
        revision: 1,
        name: 'Updated steps',
        stages: [agent('new')],
      },
      later(1),
    )

    await setWorkflowEnabled(teamId, projectId, workflowId, true, later(2), edited.revision)
    for (const stale of [{}, { expectedRevision: 1 }, { expectedRevision: -1 }]) {
      expect(await launch({ workflowId, ...stale })).toMatchObject({ isError: true })
    }
    expect(await workflowRuns().countDocuments({ teamId })).toBe(0)
    expect(await list()).toMatchObject([{ id: workflowId, revision: 3 }])
    expect(json(await launch({ workflowId, expectedRevision: 3 }))).toMatchObject({ workflowId })
    expect(await workflowRuns().findOne({ teamId })).toMatchObject({
      workflowRevision: 3,
      definitionSnapshot: { stages: [{ title: 'new' }] },
    })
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

  test('a report adds recorded turn usage since the stage started and fails past the token cap', async () => {
    const definition = await create([agent('step')], { maxTokensPerRun: 100 })
    const run = await start(definition._id)
    const handlers = workflowToolModule(true).handlers(ctx())

    setStageRunners({ ...defaultStageRunners, agentStep: () => Promise.resolve({ started: true }) })
    await sweepWorkflows(later(1))

    const pending = (await workflowRuns().findOne({ _id: run._id }))!

    await agentTokenUsage().insertOne({
      recordId: new ObjectId().toHexString(),
      sessionId,
      userId,
      teamId,
      operation: 'agent.turn',
      source: 'agent-runtime',
      kind: 'step_total',
      accounting: 'upstream_reported',
      provider: 'codex',
      modelId: 'm',
      tokens: { totalTokens: 150 },
      createdAt: later(2),
      turnSource: 'agent.resource',
    } as never)
    const result = (await handlers[STAGE_REPORT_TOOL]!({
      runId: run._id.toHexString(),
      effectKey: pending.pendingEffectKey!,
      outcome: 'advance',
      summary: 'done',
    })) as Result

    expect(result.isError).toBeUndefined()
    expect(await workflowRuns().findOne({ _id: run._id })).toMatchObject({
      status: 'failed',
      reason: 'token_cap',
      tokens: 150,
    })
  })

  test('refuses a workflow_start past 20 open runs', async () => {
    const definition = await create([agent('step')])

    for (let index = 0; index < 20; index += 1) await start(definition._id)
    const result = (await workflowToolModule(true).handlers(ctx())[START_TOOL]!({
      workflowId: definition._id.toHexString(),
    })) as Result

    expect(result.isError).toBe(true)
    expect(result.content[0]!.text).toContain('too many open runs')
    expect(
      await workflowRuns().countDocuments({
        workflowId: definition._id,
        status: { $in: ['queued', 'running', 'waiting_approval', 'paused'] },
      }),
    ).toBe(20)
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
