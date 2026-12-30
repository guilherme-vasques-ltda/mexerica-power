// Workflows (MEP-1791) against MongoDB: a failed step waits for a person, survives a restart, and
// one choice alone counts. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { removeAccess, seedProject, seedTeam } from './access-test-support'
import { defaultStageRunners, resetStageRunners, setStageRunners } from './ports'
import { recover } from './recovery'
import { repeatCheck } from './repetition'
import { cancelRun, createWorkflow, reportAgentResult, resumeRun, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'

import type { RecoverChoice, StageDef } from './policy'
import type { WorkflowRun } from './store'

const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const projectId = 'project-recover'
const sessionId = `wf-recover-${team}`
const T0 = new Date('2026-12-22T12:00:00.000Z')
const later = (seconds: number) => new Date(T0.getTime() + seconds * 1000)
const DAY = 24 * 60 * 60

const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: 'Do the work',
})

const read = async (run: WorkflowRun) => (await workflowRuns().findOne({ _id: run._id }))!
const report = async (
  run: WorkflowRun,
  outcome: 'advance' | 'fail' | 'block',
  output: string,
  at: Date,
) => {
  const now = await read(run)

  return reportAgentResult(
    team,
    run._id.toHexString(),
    now.pendingEffectKey ?? '',
    outcome,
    output,
    5,
    undefined,
    at,
  )
}

/** Three steps: the first is done, the second said it cannot go on. */
async function failedOnSecond(extra: Record<string, unknown> = {}): Promise<WorkflowRun> {
  const definition = await createWorkflow(
    team,
    projectId,
    ana,
    { name: 'Three', sessionId, stages: [agent('a'), agent('b'), agent('c')], ...extra },
    T0,
  )
  const run = await startRun(
    { teamId: team, projectId, workflowId: definition._id.toHexString(), startedBy: ana },
    T0,
  )

  await sweepWorkflows(later(1))
  await report(run, 'advance', 'A is ready', later(2))
  await sweepWorkflows(later(3))
  await report(run, 'fail', 'The page is gone', later(4))

  return read(run)
}

const choose = (run: WorkflowRun, choice: RecoverChoice, by = ana, guidance?: string) =>
  recover(
    team,
    run._id.toHexString(),
    by,
    {
      choice,
      version: run.version,
      ...(guidance ? { guidance } : {}),
      ...(choice === 'retry' ? { repeat: repeatCheck(run, run.failure, choice) } : {}),
    },
    later(10),
  )

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise

    return null
  } catch (error) {
    return (error as { code?: string }).code
  }
}

const clean = async () => {
  await workflows().deleteMany({ teamId: team })
  await workflowRuns().deleteMany({ teamId: team })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('recovering a failed step', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWorkflowIndexes()
    await seedTeam(team, [ana])
    await seedProject(team, projectId, ana)
    await agentConversations().insertOne({
      sessionId,
      teamId: team,
      userId: ana,
      mexericaProjectId: projectId,
      title: 'workflow',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: T0,
      lastActiveAt: T0,
    } as never)
  })
  beforeEach(async () => {
    await clean()
    setStageRunners({
      ...defaultStageRunners,
      agentStep: () => Promise.resolve({ started: true }),
    })
  })
  afterAll(async () => {
    await clean()
    await agentConversations().deleteMany({ sessionId })
    await removeAccess(team)
    resetStageRunners()
    await closeDb()
  })

  test('the run keeps what was ready, its slot and its record, and no sweep moves it', async () => {
    const run = await failedOnSecond()

    expect(run).toMatchObject({
      status: 'paused',
      reason: 'stage_failed',
      stageIndex: 1,
      lastOutput: 'A is ready',
      lastOutputStage: 'a',
      tokens: 10,
      failure: { stageKey: 'b', cause: 'reported', said: 'The page is gone' },
    })
    expect(run.openSlot).toBeNumber()
    expect(run.expireAt).toBeUndefined()
    await sweepWorkflows(later(40 * DAY))
    expect(await read(run)).toEqual(run)
  })

  test('a silent Bot waits for a person after a lost answer, and its late answer is ignored', async () => {
    const definition = await createWorkflow(
      team,
      projectId,
      ana,
      { name: 'Silent', sessionId, stages: [agent('a')], maxAttemptsPerStage: 1 },
      T0,
    )
    const started = await startRun(
      { teamId: team, projectId, workflowId: definition._id.toHexString(), startedBy: ana },
      T0,
    )

    await sweepWorkflows(later(1))
    const old = (await read(started)).pendingEffectKey!

    await sweepWorkflows(later(700))
    const run = await read(started)

    expect(run).toMatchObject({ status: 'paused', failure: { cause: 'no_answer' } })
    expect(run.failure?.said).toBeUndefined()
    const lateReport = () =>
      reportAgentResult(
        team,
        run._id.toHexString(),
        old,
        'advance',
        'late',
        5,
        undefined,
        later(701),
      )

    await lateReport()
    expect(await read(run)).toEqual(run)
    await choose(run, 'retry')
    await sweepWorkflows(later(702))
    await lateReport()
    expect(await read(run)).toMatchObject({ status: 'running', stageIndex: 0, tokens: 0 })
  })

  test('trying again with guidance runs the same step under a new key and ends normally', async () => {
    const run = await failedOnSecond()
    const again = await choose(run, 'retry', ana, '  Use the archive  ')

    expect(again).toMatchObject({ status: 'queued', attempt: 0, guidance: 'Use the archive' })
    expect(again.failure).toBeUndefined()
    await sweepWorkflows(later(11))
    expect((await read(run)).pendingEffectKey).toBe(`${run._id.toHexString()}:b:0:r1`)
    await report(run, 'advance', 'B is ready', later(12))
    const next = await read(run)

    expect(next).toMatchObject({ stageIndex: 2, lastOutput: 'B is ready' })
    expect(next.guidance).toBeUndefined()
  })

  test('confirming and skipping both preserve the last successful result', async () => {
    const confirmed = await choose(await failedOnSecond(), 'confirm')

    expect(confirmed).toMatchObject({
      status: 'queued',
      stageIndex: 2,
      lastOutput: 'A is ready',
      setAside: [{ stageKey: 'b', choice: 'confirm', by: ana }],
    })
    const skipped = await choose(await failedOnSecond(), 'skip')

    expect(skipped).toMatchObject({
      stageIndex: 2,
      lastOutput: 'A is ready',
      setAside: [{ stageKey: 'b', choice: 'skip', by: ana }],
    })
  })

  test('two people choose at once and only one choice counts; repeating it runs nothing', async () => {
    const run = await failedOnSecond()
    const codes = await Promise.all([
      codeOf(choose(run, 'skip')),
      codeOf(choose(run, 'retry', bia)),
    ])

    expect(codes.toSorted()).toEqual(['conflict', null] as never)
    const settled = await read(run)

    expect(await codeOf(choose(run, 'skip'))).toBe('conflict')
    expect(await read(run)).toEqual(settled)
  })

  test('retry needs acknowledgement of this run and action, including for an older app', async () => {
    const run = await failedOnSecond()
    const id = run._id.toHexString()
    const other = await failedOnSecond()
    const attempt = { choice: 'retry' as const, version: run.version }

    for (const repeat of [
      undefined,
      repeatCheck(other, other.failure, 'retry'),
      repeatCheck(run, run.failure, 'handoff'),
      repeatCheck({ ...run, version: run.version - 1 }, run.failure, 'retry'),
    ]) {
      expect(await codeOf(recover(team, id, ana, { ...attempt, repeat }))).toBe(
        'workflow_repeat_check_required',
      )
    }
    expect(await codeOf(resumeRun(team, id, later(10), ana))).toBe('workflow_repeat_check_required')
    expect(await read(run)).toEqual(run)
    expect(await choose(run, 'retry')).toMatchObject({ status: 'queued', round: 1 })
    expect(await codeOf(choose(run, 'retry'))).toBe('conflict')
    const ended = await cancelRun(team, other._id.toHexString(), later(10), ana)

    expect(ended).toMatchObject({ status: 'cancelled' })
    expect(ended.failure).toBeUndefined()
    expect(ended.openSlot).toBeUndefined()
  })

  test('a Bot that reports a block keeps its summary apart from the successful result', async () => {
    const run = await failedOnSecond()

    await choose(run, 'retry')
    await sweepWorkflows(later(11))
    const blocked = (await report(run, 'block', 'Waiting for access', later(12)))!

    expect(blocked.failure?.said).toBe('Waiting for access')
    expect(blocked.lastOutput).toBe('A is ready')
    expect((await choose(blocked, 'retry')).retryContext?.said).toBe('Waiting for access')
  })

  test('a second report replaces the old one, an empty one clears it and success starts fresh', async () => {
    const run = await failedOnSecond()
    const retry = await choose(run, 'retry')

    expect(retry.retryContext?.said).toBe('The page is gone')
    await sweepWorkflows(later(11))
    await report(run, 'fail', 'Latest ' + 'x'.repeat(1_000), later(12))
    const second = await choose(await read(run), 'retry')

    expect(second.retryContext?.said).toHaveLength(320)
    expect(second.retryContext?.said).toStartWith('Latest ')
    expect(second.lastOutput).toBe('A is ready')
    await sweepWorkflows(later(13))
    await report(run, 'fail', '   ', later(14))
    const empty = await choose(await read(run), 'retry')

    expect(empty.retryContext).toBeUndefined()
    await sweepWorkflows(later(15))
    await report(run, 'advance', 'B is ready', later(16))
    await sweepWorkflows(later(17))
    await report(run, 'fail', 'C stopped', later(18))
    const next = await choose(await read(run), 'retry')

    expect(next.lastOutput).toBe('B is ready')
    expect(next.retryContext?.said).toBe('C stopped')
  })

  test('a new try spends from the same token limit', async () => {
    const run = await failedOnSecond({ maxTokensPerRun: 12 })

    await choose(run, 'retry')
    await sweepWorkflows(later(11))
    await report(run, 'advance', 'too much', later(12))
    expect(await read(run)).toMatchObject({ status: 'failed', reason: 'token_cap', tokens: 15 })
  })
})
