// Workflows against a real MongoDB: restart recovery, concurrency limits, team isolation and
// idempotent runner reports. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { removeAccess, seedProject, seedTeam } from './access-test-support'
import { canDecideOnRun } from './management'
import { GATE_POLL_MS, MAX_OPEN_RUNS_PER_WORKFLOW } from './policy'
import { defaultStageRunners, resetStageRunners, setStageRunners } from './ports'
import { presentRun } from './present'
import { recover } from './recovery'
import {
  cancelRun,
  createWorkflow,
  decide,
  pauseRun,
  reportAgentResult,
  resumeRun,
  startRun,
} from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'

import type { HumanApprovalStage, StageDef } from './policy'

const teamA = new ObjectId().toHexString()
const teamB = new ObjectId().toHexString()
const projectA = 'project-a'
const sessionA = `wf-${teamA}`
const userA = new ObjectId().toHexString()
const userB = new ObjectId().toHexString()
const T0 = new Date('2026-12-20T12:00:00.000Z')
const later = (seconds: number) => new Date(T0.getTime() + seconds * 1000)

const agent = (key: string, timeoutMinutes = 10): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes,
  instructions: 'Do the work',
})

const approval = (key: string): HumanApprovalStage => ({
  key,
  title: key,
  kind: 'human_approval',
  timeoutMinutes: 1440,
  prompt: 'Approve?',
})

const create = (stages: StageDef[], extra: Record<string, unknown> = {}) =>
  createWorkflow(
    teamA,
    projectA,
    userA,
    { name: 'Test workflow', sessionId: sessionA, stages, ...extra },
    T0,
  )

const start = (workflowId: string, queuedAt = T0) =>
  startRun({ teamId: teamA, projectId: projectA, workflowId, startedBy: userA }, queuedAt)

async function errorOf(promise: Promise<unknown>) {
  try {
    await promise

    return null
  } catch (error) {
    return error as { status?: number; code?: string; message: string }
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Workflows', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWorkflowIndexes()
    await seedTeam(teamA, [userA])
    await seedProject(teamA, projectA, userA)
    await agentConversations().deleteMany({ sessionId: sessionA })
    await agentConversations().insertOne({
      sessionId: sessionA,
      teamId: teamA,
      userId: userA,
      mexericaProjectId: projectA,
      title: 'workflow',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: T0,
      lastActiveAt: T0,
    })
  })
  beforeEach(async () => {
    await workflows().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await workflowRuns().deleteMany({ teamId: { $in: [teamA, teamB] } })
    resetStageRunners()
  })
  afterAll(async () => {
    await workflows().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await workflowRuns().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await agentConversations().deleteMany({ sessionId: sessionA })
    await removeAccess(teamA)
    resetStageRunners()
    await closeDb()
  })

  test('creating a workflow requires a conversation of this project owned by its creator', async () => {
    const base = { name: 'Bad session', stages: [agent('step')] }

    expect(
      (await errorOf(createWorkflow(teamA, projectA, userA, { ...base, sessionId: 'missing' }, T0)))
        ?.code,
    ).toBe('invalid_session')
    expect(
      (await errorOf(createWorkflow(teamA, projectA, userB, { ...base, sessionId: sessionA }, T0)))
        ?.code,
    ).toBe('invalid_session')
  })

  test('restart: a reloaded run resumes at stage 2 without re-executing stage 1', async () => {
    const definition = await create([agent('step1'), agent('step2')])
    const run = await start(definition._id.toHexString())
    const calls: string[] = []
    const runner = {
      ...defaultStageRunners,
      agentStep: (_run: unknown, _stage: unknown, key: string) => {
        calls.push(key)

        return Promise.resolve({ outcome: 'advance' as const, tokens: 5 })
      },
    }

    expect(run.status).toBe('queued')
    setStageRunners(runner)
    await sweepWorkflows(later(1))
    let current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'running', stageIndex: 1, attempt: 0, tokens: 5 })
    expect(calls).toEqual([`${run._id.toHexString()}:step1:0`])

    resetStageRunners()
    setStageRunners(runner)
    current = await workflowRuns().findOne({ _id: run._id })
    expect(current?.stageIndex).toBe(1)
    await sweepWorkflows(later(2))
    current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'completed', stageIndex: 1, tokens: 10 })
    expect(calls).toHaveLength(2)
    expect(calls[1]).toBe(`${run._id.toHexString()}:step2:0`)
    expect(calls.filter((key) => key.endsWith(':step1:0'))).toHaveLength(1)
  })

  test('five runs with limit 2 keep two running in FIFO order, and completing one promotes the oldest', async () => {
    const definition = await create([agent('step')], { maxConcurrentRuns: 2 })
    const started: string[] = []

    for (let index = 0; index < 5; index += 1)
      started.push((await start(definition._id.toHexString(), later(index)))._id.toHexString())
    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ started: true }),
    })
    await Promise.all([sweepWorkflows(later(10)), sweepWorkflows(later(10))])
    let running = await workflowRuns()
      .find({ workflowId: definition._id, status: 'running' })
      .sort({ queuedAt: 1 })
      .toArray()
    let queued = await workflowRuns()
      .find({ workflowId: definition._id, status: 'queued' })
      .sort({ queuedAt: 1 })
      .toArray()

    expect(running.map((row) => row._id.toHexString())).toEqual([started[0]!, started[1]!])
    expect(queued.map((row) => row._id.toHexString())).toEqual([
      started[2]!,
      started[3]!,
      started[4]!,
    ])
    await cancelRun(teamA, started[0]!, later(20))
    await sweepWorkflows(later(30))
    running = await workflowRuns()
      .find({ workflowId: definition._id, status: 'running' })
      .sort({ queuedAt: 1 })
      .toArray()
    queued = await workflowRuns()
      .find({ workflowId: definition._id, status: 'queued' })
      .sort({ queuedAt: 1 })
      .toArray()

    expect(running.map((row) => row._id.toHexString())).toEqual([started[1]!, started[2]!])
    expect(queued.map((row) => row._id.toHexString())).toEqual([started[3]!, started[4]!])
  })

  test('forty parallel starts keep exactly twenty open runs and reject the rest', async () => {
    const definition = await create([agent('step')])
    const workflowId = definition._id.toHexString()
    const results = await Promise.allSettled(
      Array.from({ length: 40 }, (_, index) => start(workflowId, later(index))),
    )
    const started = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    )
    const rejected = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason as { status?: number; code?: string }] : [],
    )

    expect(started).toHaveLength(MAX_OPEN_RUNS_PER_WORKFLOW)
    expect(rejected).toHaveLength(40 - MAX_OPEN_RUNS_PER_WORKFLOW)
    for (const error of rejected)
      expect(error).toMatchObject({ status: 409, code: 'too_many_runs' })
    const rows = await workflowRuns().find({ workflowId: definition._id }).toArray()

    expect(rows).toHaveLength(MAX_OPEN_RUNS_PER_WORKFLOW)
    expect(rows.map((row) => row.openSlot).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      Array.from({ length: MAX_OPEN_RUNS_PER_WORKFLOW }, (_, slot) => slot),
    )
  })

  test('cancelling a run frees its slot for the next start', async () => {
    const definition = await create([agent('step')])
    const workflowId = definition._id.toHexString()
    const started: Awaited<ReturnType<typeof start>>[] = []

    for (let index = 0; index < MAX_OPEN_RUNS_PER_WORKFLOW; index += 1)
      started.push(await start(workflowId, later(index)))
    const cancelled = started[7]!
    const freed = cancelled.openSlot

    expect(freed).toBeTypeOf('number')
    await cancelRun(teamA, cancelled._id.toHexString(), later(100))
    expect((await workflowRuns().findOne({ _id: cancelled._id }))?.openSlot).toBeUndefined()
    const fresh = await start(workflowId, later(101))

    expect(fresh.openSlot).toBe(freed)
    expect(
      await workflowRuns().countDocuments({
        workflowId: definition._id,
        status: { $in: ['queued', 'running', 'waiting_approval', 'paused'] },
      }),
    ).toBe(MAX_OPEN_RUNS_PER_WORKFLOW)
  })

  test('a completed run releases its slot', async () => {
    const definition = await create([agent('step')])
    const run = await start(definition._id.toHexString())

    expect(run.openSlot).toBe(0)
    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ outcome: 'advance' }),
    })
    await sweepWorkflows(later(1))
    const completed = await workflowRuns().findOne({ _id: run._id })

    expect(completed).toMatchObject({ status: 'completed' })
    expect(completed?.openSlot).toBeUndefined()
    const fresh = await start(definition._id.toHexString(), later(2))

    expect(fresh.openSlot).toBe(0)
  })

  test('another team cannot decide, pause or cancel this team’s run', async () => {
    const definition = await create([agent('step')])
    const run = await start(definition._id.toHexString())
    const id = run._id.toHexString()

    expect((await errorOf(decide(teamB, id, userB, 'cancel', true)))?.status).toBe(404)
    expect((await errorOf(pauseRun(teamB, id)))?.status).toBe(404)
    expect((await errorOf(cancelRun(teamB, id)))?.status).toBe(404)
    const current = await workflowRuns().findOne({ _id: run._id })

    expect(current?.status).toBe('queued')
  })

  test('deciding without permission is refused and the run stays waiting', async () => {
    const definition = await create([approval('approve')])
    const run = await start(definition._id.toHexString())
    const id = run._id.toHexString()

    await sweepWorkflows(later(1))
    expect((await workflowRuns().findOne({ _id: run._id }))?.status).toBe('waiting_approval')
    const refused = await errorOf(decide(teamA, id, userA, 'approve', false))

    expect(refused?.status).toBe(403)
    expect(refused?.code).toBe('forbidden')
    expect((await workflowRuns().findOne({ _id: run._id }))?.status).toBe('waiting_approval')
    const done = await decide(teamA, id, userA, 'approve', true, later(2))

    expect(done.status).toBe('completed')
    expect(
      canDecideOnRun({ visibility: 'team', createdBy: 'x', memberIds: [] }, userA, 'EDITOR'),
    ).toBe(true)
    expect(
      canDecideOnRun({ visibility: 'team', createdBy: 'x', memberIds: [] }, userA, 'VIEWER'),
    ).toBe(false)
    expect(
      canDecideOnRun(
        { visibility: 'private', createdBy: 'someone-else', memberIds: [] },
        userA,
        'ADMINISTRATOR',
      ),
    ).toBe(false)
  })

  test('a duplicate agent result report is a no-op', async () => {
    const definition = await create([agent('step1'), agent('step2')])
    const run = await start(definition._id.toHexString())
    const id = run._id.toHexString()

    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ started: true }),
    })
    await sweepWorkflows(later(1))
    const pending = await workflowRuns().findOne({ _id: run._id })
    const key = pending!.pendingEffectKey!

    expect(pending?.status).toBe('running')
    const applied = await reportAgentResult(
      teamA,
      id,
      key,
      'advance',
      'first output',
      7,
      undefined,
      later(2),
    )

    expect(applied).toMatchObject({ status: 'running', stageIndex: 1, tokens: 7 })
    const duplicate = await reportAgentResult(
      teamA,
      id,
      key,
      'advance',
      'second output',
      7,
      undefined,
      later(3),
    )

    expect(duplicate).toMatchObject({
      status: 'running',
      stageIndex: 1,
      tokens: 7,
      lastOutput: 'first output',
    })
    expect(duplicate?.receipts).toEqual([
      {
        stageKey: 'step1',
        attempt: 0,
        round: 0,
        at: later(2),
        status: 'recorded',
        output: 'first output',
      },
    ])
    expect(duplicate?.completedEffects).toEqual([key])
    expect(duplicate?.history).toHaveLength(1)
    const wrongKey = await reportAgentResult(
      teamA,
      id,
      'wrong-key',
      'fail',
      undefined,
      9,
      undefined,
      later(4),
    )

    expect(wrongKey).toMatchObject({ status: 'running', stageIndex: 1, tokens: 7 })
  })

  test('receipts survive reload, reject stale results and follow the original approval', async () => {
    const definition = await create([
      agent('a'),
      agent('b'),
      { ...approval('review'), onReject: 'b' },
    ])
    const run = await start(definition._id.toHexString())
    const id = run._id.toHexString()
    const read = async () => (await workflowRuns().findOne({ _id: run._id }))!
    const report = (key: string, output: string, second: number) =>
      reportAgentResult(teamA, id, key, 'advance', output, 2, undefined, later(second))

    setStageRunners({ ...defaultStageRunners, agentStep: () => Promise.resolve({ started: true }) })
    await sweepWorkflows(later(1))
    await report((await read()).pendingEffectKey!, '42 entries', 2)
    await sweepWorkflows(later(3))
    const oldKey = (await read()).pendingEffectKey!

    await Promise.all([report(oldKey, '38 confirmed', 4), report(oldKey, '38 confirmed', 4)])
    await workflows().updateOne(
      { _id: definition._id },
      { $set: { 'stages.2.prompt': 'New approval' }, $inc: { revision: 1 } },
    )
    const shown = presentRun(await read(), later(5), { userId: userA, canDecide: true })

    expect(shown).toMatchObject({ status: 'waiting_approval', workflowRevision: 1, tokens: 4 })
    expect(shown.stages[2]).toMatchObject({ prompt: 'Approve?' })
    expect(shown.receipts).toEqual([
      {
        stageKey: 'a',
        attempt: 0,
        round: 0,
        at: later(2).toISOString(),
        status: 'recorded',
        output: '42 entries',
      },
      {
        stageKey: 'b',
        attempt: 0,
        round: 0,
        at: later(4).toISOString(),
        status: 'recorded',
        output: '38 confirmed',
      },
    ])

    await decide(teamA, id, userA, 'reject', true, later(6))
    await sweepWorkflows(later(7))
    await report(oldKey, 'Outdated', 8)
    const rerun = await read()

    expect(rerun.receipts?.map((step) => step.stageKey)).toEqual(['a'])
    expect(rerun.pendingEffectKey).not.toEqual(oldKey)
    const full = `${'x'.repeat(620)}\n39 confirmed, pending the final import.`

    await report(rerun.pendingEffectKey!, full, 9)
    const done = await decide(teamA, id, userA, 'approve', true, later(10))
    const completed = presentRun(done, later(10), { userId: userA, canDecide: true })

    expect(done.receipts?.map((step) => step.output)).toEqual(['42 entries', `${'x'.repeat(511)}…`])
    expect(completed.lastOutput).toBe(full)
    expect(completed.proof).toMatchObject({
      stageKey: 'b',
      attempt: 0,
      round: 1,
      status: 'recorded',
    })
    expect(done.expireAt).toBeDefined()
  })

  test('reporting a result with another team id is a no-op and leaves the run untouched', async () => {
    const definition = await create([agent('step1'), agent('step2')])
    const run = await start(definition._id.toHexString())
    const id = run._id.toHexString()

    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ started: true }),
    })
    await sweepWorkflows(later(1))
    const pending = await workflowRuns().findOne({ _id: run._id })
    const key = pending!.pendingEffectKey!

    expect(
      await reportAgentResult(teamB, id, key, 'advance', 'hijack', 99, undefined, later(2)),
    ).toBeNull()
    const untouched = await workflowRuns().findOne({ _id: run._id })

    expect(untouched).toMatchObject({ status: 'running', stageIndex: 0, tokens: 0 })
    expect(untouched?.pendingEffectKey).toBe(key)
    expect(untouched?.completedEffects).toEqual([])
  })

  test('default agent_step runner blocks as not wired', async () => {
    const definition = await create([agent('step')])
    const run = await start(definition._id.toHexString())

    await sweepWorkflows(later(1))
    const current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'paused', reason: 'not_wired' })
    expect(current?.pendingEffectKey).toBeUndefined()
    expect(current?.completedEffects).toEqual([])
  })

  test('an expired Agent call with budget and tries left waits for a person to resume it', async () => {
    const definition = await create([agent('step', 1)], {
      maxAttemptsPerStage: 3,
      maxTokensPerRun: 10,
    })
    const run = await start(definition._id.toHexString())
    const id = run._id.toHexString()
    const wakes: string[] = []

    setStageRunners({
      ...defaultStageRunners,
      agentStep: (_run, _stage, key) => {
        wakes.push(key)

        return Promise.resolve({ started: true })
      },
    })
    await sweepWorkflows(later(1))
    const firstKey = `${id}:step:0`

    expect((await workflowRuns().findOne({ _id: run._id }))?.pendingEffectKey).toBe(firstKey)
    await sweepWorkflows(later(61))
    await sweepWorkflows(later(62))
    const paused = await workflowRuns().findOne({ _id: run._id })

    expect(paused).toMatchObject({
      status: 'paused',
      reason: 'stage_failed',
      failure: { cause: 'no_answer' },
      attempt: 0,
      tokens: 0,
    })
    expect(paused?.pendingEffectKey).toBeUndefined()
    expect(wakes).toEqual([firstKey])

    await expect(resumeRun(teamA, id, later(63), userA)).rejects.toMatchObject({
      code: 'workflow_repeat_check_required',
    })
    await recover(
      teamA,
      id,
      userA,
      { choice: 'retry', version: paused!.version, checked: true },
      later(63),
    )
    await sweepWorkflows(later(64))
    const newKey = `${id}:step:0:r1`

    expect(wakes).toEqual([firstKey, newKey])
    const late = await reportAgentResult(
      teamA,
      id,
      firstKey,
      'advance',
      'Late',
      2,
      undefined,
      later(65),
    )

    expect(late).toMatchObject({ status: 'running', pendingEffectKey: newKey, tokens: 0 })
    expect(late?.failure).toBeUndefined()
  })

  test('an Agent stage past its deadline before any claim retries with a new attempt key', async () => {
    const definition = await create([agent('step', 1)], { maxAttemptsPerStage: 3 })
    const run = await start(definition._id.toHexString())

    // A runner was never called before the deadline.
    await workflowRuns().updateOne({ _id: run._id }, { $set: { status: 'running' } })
    await sweepWorkflows(later(60))
    const current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'running', attempt: 1 })
    expect(current?.pendingEffectKey).toBeUndefined()
    expect(current?.idempotencyKey).toBe(`${run._id.toHexString()}:step:1`)
  })

  test('a valid advance at the token limit can still finish the run', async () => {
    const definition = await create([agent('step'), approval('gate')], { maxTokensPerRun: 10 })
    const run = await start(definition._id.toHexString())

    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ outcome: 'advance', output: 'Done', tokens: 10 }),
    })
    await sweepWorkflows(later(1))
    expect(await workflowRuns().findOne({ _id: run._id })).toMatchObject({
      status: 'waiting_approval',
      tokens: 10,
      receipts: [{ stageKey: 'step', output: 'Done' }],
    })
    expect(
      await decide(teamA, run._id.toHexString(), userA, 'approve', true, later(2)),
    ).toMatchObject({ status: 'completed', tokens: 10 })
  })

  test('a valid advance at the token limit keeps its result and never wakes the next Agent', async () => {
    const definition = await create([agent('a'), agent('b')], { maxTokensPerRun: 10 })
    const run = await start(definition._id.toHexString())
    const wakes: string[] = []

    setStageRunners({
      ...defaultStageRunners,
      agentStep: (_run, stage) => {
        wakes.push(stage.key)

        return Promise.resolve({ outcome: 'advance', output: 'Done', tokens: 10 })
      },
    })
    await sweepWorkflows(later(1))
    await sweepWorkflows(later(2))
    const stopped = await workflowRuns().findOne({ _id: run._id })

    expect(stopped).toMatchObject({
      status: 'failed',
      reason: 'token_cap',
      stageIndex: 1,
      tokens: 10,
      receipts: [{ stageKey: 'a', output: 'Done' }],
    })
    expect(stopped?.openSlot).toBeUndefined()
    expect(wakes).toEqual(['a'])
  })

  test('an expired legacy attempt at the token limit cannot schedule its last retry', async () => {
    const definition = await create([agent('step', 1)], {
      maxAttemptsPerStage: 3,
      maxTokensPerRun: 10,
    })
    const run = await start(definition._id.toHexString())

    // The previous rule could schedule attempt 1 after attempt 0 used the entire budget.
    await workflowRuns().updateOne(
      { _id: run._id },
      {
        $set: {
          status: 'running',
          attempt: 1,
          tokens: 10,
          idempotencyKey: `${run._id.toHexString()}:step:1`,
        },
      },
    )
    await sweepWorkflows(later(60))
    const stopped = await workflowRuns().findOne({ _id: run._id })

    expect(stopped).toMatchObject({ status: 'failed', reason: 'token_cap', attempt: 1, tokens: 10 })
    expect(stopped?.pendingEffectKey).toBeUndefined()
    expect(stopped?.stageDeadlineAt).toBeUndefined()
  })

  test('approving a waiting run queues it instead of bypassing the concurrency limit', async () => {
    const definition = await create([agent('prep'), approval('gate'), agent('work')], {
      maxConcurrentRuns: 1,
    })
    const runA = await start(definition._id.toHexString(), later(0))

    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ outcome: 'advance' }),
    })
    await sweepWorkflows(later(1))
    let currentA = await workflowRuns().findOne({ _id: runA._id })

    expect(currentA).toMatchObject({ status: 'waiting_approval', stageIndex: 1 })
    const runB = await start(definition._id.toHexString(), later(2))

    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ started: true }),
    })
    await sweepWorkflows(later(3))
    expect((await workflowRuns().findOne({ _id: runB._id }))?.status).toBe('running')
    const approved = await decide(teamA, runA._id.toHexString(), userA, 'approve', true, later(4))

    expect(approved).toMatchObject({ status: 'queued', stageIndex: 2 })
    expect(approved.queuedAt).toEqual(later(0))
    await sweepWorkflows(later(5))
    currentA = await workflowRuns().findOne({ _id: runA._id })

    expect(currentA?.status).toBe('queued')
    expect((await workflowRuns().findOne({ _id: runB._id }))?.status).toBe('running')
    await cancelRun(teamA, runB._id.toHexString(), later(6))
    await sweepWorkflows(later(7))
    currentA = await workflowRuns().findOne({ _id: runA._id })

    expect(currentA).toMatchObject({ status: 'running', stageIndex: 2, attempt: 0 })
  })

  test('promotion starts the stage deadline at claim time, not queue time', async () => {
    const definition = await create([agent('step', 1)])
    const run = await start(definition._id.toHexString(), T0)
    let calls = 0

    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => {
        calls += 1

        return Promise.resolve({ started: true })
      },
    })
    await sweepWorkflows(later(120))
    const current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'running', attempt: 0 })
    expect(current?.stageDeadlineAt).toEqual(new Date(later(120).getTime() + 60_000))
    expect(current?.pendingEffectKey).toBe(`${run._id.toHexString()}:step:0`)
    expect(calls).toBe(1)
  })

  test('a not-yet gate waits with the same attempt and the timeout still retries it', async () => {
    const previous = config.mexericaScheduledGate.httpGatesEnabled
    let definition

    config.mexericaScheduledGate.httpGatesEnabled = true
    try {
      definition = await create(
        [
          {
            key: 'gate',
            title: 'Gate',
            kind: 'gate_check',
            timeoutMinutes: 10,
            gate: { kind: 'http', url: 'https://example.com' },
          },
        ],
        { maxAttemptsPerStage: 3 },
      )
    } finally {
      config.mexericaScheduledGate.httpGatesEnabled = previous
    }
    const run = await start(definition._id.toHexString(), T0)
    let calls = 0

    setStageRunners({
      ...defaultStageRunners,
      gateCheck: () => {
        calls += 1

        return Promise.resolve({ outcome: 'wait' })
      },
    })
    await sweepWorkflows(later(1))
    let current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'running', attempt: 0 })
    expect(current?.pendingEffectKey).toBeUndefined()
    expect(current?.completedEffects).toEqual([])
    expect(current?.notBefore).toEqual(new Date(later(1).getTime() + GATE_POLL_MS))
    expect(calls).toBe(1)
    await sweepWorkflows(later(2))
    expect(calls).toBe(1)
    await sweepWorkflows(new Date(current!.notBefore!.getTime() + 1000))
    expect(calls).toBe(2)
    current = await workflowRuns().findOne({ _id: run._id })
    expect(current?.attempt).toBe(0)
    await sweepWorkflows(later(700))
    current = await workflowRuns().findOne({ _id: run._id })

    expect(current).toMatchObject({ status: 'running', attempt: 1 })
    expect(current?.notBefore).toBeUndefined()
    expect(current?.pendingEffectKey).toBeUndefined()
  })
})
