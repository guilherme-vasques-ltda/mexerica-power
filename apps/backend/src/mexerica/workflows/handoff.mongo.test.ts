// Workflows (MEP-1791) against MongoDB: a failed step handed to another Bot. The wake-ups, the Bot
// tool and the guard of a held turn are the real ones. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { taskMessageId, taskPrompt } from '@/lib/agent/reminder-task'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { mongoStore } from '@/mexerica/plugins/store'
import { projects } from '@/mexerica/projects/store'
import { WORKFLOWS_TEAM_DATA } from '@/mexerica/team-data/workflows-data'

import { stageEndAfterRead } from './after-read'
import { workflowFailureLead } from './failure-excerpt'
import { resetStageRunners, setStageRunners } from './ports'
import { presentRun } from './present'
import { HANDED_OVER_NOTE } from './recover'
import { previewHandoff, recover } from './recovery'
import { workflowStageRunners } from './runners'
import { createWorkflow, pauseRun, resumeRun, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'
import { STAGE_REPORT_TOOL, workflowToolModule } from './tools'
import { skipStaleWorkflowAlarm } from './withdraw'

import type { StageDef } from './policy'
import type { WorkflowRun } from './store'

const teamId = new ObjectId()
const team = teamId.toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const projectId = `project-handoff-${team}`
const first = `wf-handoff-${team}`
const second = `${first}-second`
const biaBot = `${first}-bia`
// The Bot tool reads the real clock, so the sweeps run right around it.
const T0 = new Date()
const later = (seconds: number) => new Date(T0.getTime() + seconds * 1000)

const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: `Do ${key}`,
})
const conversation = (sessionId: string, userId: string, over: Record<string, unknown> = {}) => ({
  sessionId,
  teamId: team,
  userId,
  mexericaProjectId: projectId,
  title: sessionId,
  generalAccess: 'none',
  firstMessage: 'hi',
  messageCount: 0,
  createdAt: T0,
  lastActiveAt: T0,
  ...over,
})
const read = async (run: WorkflowRun) => (await workflowRuns().findOne({ _id: run._id }))!
const wakeUp = async (run: WorkflowRun) =>
  reminders().findOne({ dedupeKey: `wf-${(await read(run)).pendingEffectKey ?? ''}` })

async function excerptForWake(run: WorkflowRun) {
  const wake = await wakeUp(run)

  if (!wake) throw new Error('Expected a queued workflow wake')
  const message = {
    id: taskMessageId(wake),
    metadata: systemSender(`${SCHEDULED_WORK_SENDER}${wake._id.toHexString()}`, 'Scheduled work'),
  }

  expect(taskPrompt(wake)).not.toContain(`${first} says fail`)

  return workflowFailureLead([message], {
    teamId: team,
    userId: wake.userId,
    sessionId: wake.sessionId,
  })
}

/** The Bot of that conversation reports the step the run is on, through its own tool. */
async function report(sessionId: string, userId: string, run: WorkflowRun, outcome: string) {
  const { pendingEffectKey } = await read(run)
  const tools = workflowToolModule(true).handlers({ userId, teamId: team, sessionId, locale: 'en' })
  const answer = await tools[STAGE_REPORT_TOOL]!({
    runId: run._id.toHexString(),
    effectKey: pendingEffectKey,
    outcome,
    summary: `${sessionId} says ${outcome}`,
  })

  return (answer as { isError?: boolean }).isError === true ? 'refused' : 'taken'
}

async function failedOnSecond(input?: string): Promise<WorkflowRun> {
  const definition = await createWorkflow(
    team,
    projectId,
    ana,
    { name: 'Three', sessionId: first, stages: [agent('a'), agent('b'), agent('c')] },
    T0,
  )
  const run = await startRun(
    { teamId: team, projectId, workflowId: definition._id.toHexString(), startedBy: ana, input },
    T0,
  )

  await sweepWorkflows(later(1))
  await report(first, ana, run, 'advance')
  await sweepWorkflows(later(2))
  await report(first, ana, run, 'fail')

  return read(run)
}

const handOver = async (run: WorkflowRun, by: string, sessionId: string, guidance?: string) =>
  recover(
    team,
    run._id.toHexString(),
    by,
    { choice: 'handoff', version: (await read(run)).version, sessionId, guidance, checked: true },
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

const setRole = (role: 'EDITOR' | 'VIEWER') =>
  teams().updateOne(
    { _id: teamId, 'members.userId': new ObjectId(bia) },
    { $set: { 'members.$.role': role } },
  )
/** The ways Bia stops being able to run the step she took over. */
const LOSES_ACCESS: [string, () => Promise<unknown>, string][] = [
  [
    'taken off the project',
    () => projects().updateOne({ _id: projectId }, { $set: { memberIds: [] } }),
    'paused',
  ],
  ['made a viewer', () => setRole('VIEWER'), 'paused'],
  // The sweep ends every open run of a deleted project (MEP-1878).
  ['left without the project', () => projects().deleteOne({ _id: projectId }), 'cancelled'],
]

const clean = async () => {
  await workflows().deleteMany({ teamId: team })
  await workflowRuns().deleteMany({ teamId: team })
  await reminders().deleteMany({ teamId: team })
  await agentConversations().deleteMany({ teamId: team })
  await projects().deleteMany({ teamId: team })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('handing a failed step to another Bot', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupWorkflowIndexes()
    await teams().insertOne({
      _id: teamId,
      name: 'handoff-test',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      createdAt: T0,
      updatedAt: T0,
      members: [
        { userId: new ObjectId(ana), role: 'ADMINISTRATOR', joinedAt: T0 },
        { userId: new ObjectId(bia), role: 'EDITOR', joinedAt: T0 },
      ],
    } as never)
  })
  beforeEach(async () => {
    await clean()
    await agentConversations().insertMany([
      conversation(first, ana),
      conversation(second, ana),
      conversation(biaBot, bia),
    ] as never)
    await projects().insertOne({
      _id: projectId,
      teamId: team,
      name: 'Handoff',
      folder: 'handoff',
      repos: [],
      instructions: '',
      visibility: 'members',
      memberIds: [bia],
      createdBy: ana,
      revision: 1,
      createdAt: T0,
      updatedAt: T0,
    })
    await setRole('EDITOR')
    setStageRunners(workflowStageRunners())
  })
  afterAll(async () => {
    await clean()
    await teams().deleteOne({ _id: teamId })
    resetStageRunners()
    await closeDb()
  })

  test('only that step runs with the other Bot, told what it takes over', async () => {
    const run = await failedOnSecond()
    const handed = await handOver(run, ana, second, 'Use the archive')

    expect(handed).toMatchObject({
      status: 'queued',
      stageIndex: 1,
      attempt: 0,
      stepBots: [{ stageKey: 'b', sessionId: second, userId: ana }],
    })
    expect(handed.failure).toBeUndefined()
    expect(handed.history.at(-1)).toMatchObject({ decision: 'handoff', by: ana })
    await sweepWorkflows(later(11))
    const wake = await wakeUp(run)

    expect(wake).toMatchObject({ sessionId: second, userId: ana, status: 'pending' })
    expect(wake?.askedByOthers).toBeUndefined()
    for (const part of ['Do b', 'Use the archive', HANDED_OVER_NOTE, `${first} says advance`])
      expect(wake?.text).toContain(part)
    // The Bot that had the step can no longer answer for it, even with the right key.
    expect(await report(first, ana, run, 'advance')).toBe('refused')
    expect(await report(second, ana, run, 'advance')).toBe('taken')
    await sweepWorkflows(later(13))
    expect(await wakeUp(run)).toMatchObject({ sessionId: first })
    expect((await wakeUp(run))?.text).not.toContain(HANDED_OVER_NOTE)
    expect(await report(second, ana, run, 'advance')).toBe('refused')
    expect(await report(first, ana, run, 'advance')).toBe('taken')
    expect(await read(run)).toMatchObject({ status: 'completed' })
  })

  test('previews the exact forwarded excerpts without a write, or the withheld result of a skipped step', async () => {
    const input = `Report:\n    keep this indentation\n${'<'.repeat(390)}\nDo not publish`
    const failed = await failedOnSecond(input)
    const guidance = 'Do not publish.\n    Review the archive instead.'
    const answer = { version: failed.version, sessionId: second, guidance }
    const preview = await previewHandoff(failed, ana, answer, later(9))

    expect(preview).toEqual({
      input: { state: 'partial', text: `${input.slice(0, 399)}…` },
      previousOutput: { state: 'complete', text: `${first} says advance` },
      guidance,
    })
    expect(await read(failed)).toEqual(failed)
    expect(await wakeUp(failed)).toBeNull()

    await workflowRuns().updateOne(
      { _id: failed._id },
      {
        $set: { setAside: [{ stageKey: 'a', choice: 'skip', by: ana, at: T0 }] },
        $inc: { version: 1 },
      },
    )
    const run = await read(failed)
    const nextAnswer = { ...answer, version: run.version }
    const next = await previewHandoff(run, ana, nextAnswer, later(9))

    expect(next).toEqual({ ...preview, previousOutput: { state: 'omitted' } })

    await agentConversations().updateOne({ sessionId: second }, { $set: { archivedAt: T0 } })
    expect(
      await codeOf(
        recover(team, run._id.toHexString(), ana, { choice: 'handoff', ...nextAnswer }, later(10)),
      ),
    ).toBe('invalid_session')
    expect(await read(run)).toEqual(run)
    await agentConversations().updateOne({ sessionId: second }, { $unset: { archivedAt: '' } })

    const handed = await recover(
      team,
      run._id.toHexString(),
      ana,
      { choice: 'handoff', ...nextAnswer, checked: true },
      later(10),
    )

    await sweepWorkflows(later(11))
    const wake = await wakeUp(run)
    const renderedInput = input.slice(0, 399).replaceAll('<', '&lt;')

    expect(wake).toMatchObject({ sessionId: second, dedupeKey: `wf-${handed.idempotencyKey}` })
    expect(handed.idempotencyKey).not.toBe(failed.idempotencyKey)
    expect(wake?.text).toContain(`<workflow-input>\n${renderedInput}…\n</workflow-input>`)
    expect(wake?.text).toContain(`<guidance>\n${guidance}\n</guidance>`)
    expect(wake?.text).toContain('Skipped by a person, so there is no result: "a".')
    expect(wake?.text).not.toContain(`${first} says advance`)
    expect(wake?.text).not.toContain(`${first} says fail`)
    expect((await read(run)).stageIndex).toBe(1)
  })

  test('a person hands it only to a Bot of their own in the project', async () => {
    const run = await failedOnSecond()

    await agentConversations().insertMany([
      conversation(`${first}-elsewhere`, bia, { mexericaProjectId: 'another' }),
      conversation(`${first}-archived`, bia, { archivedAt: T0 }),
      conversation(`${first}-channel`, bia, { kind: 'channel' }),
    ] as never)
    for (const [by, sessionId] of [
      [bia, second],
      [ana, biaBot],
      [ana, first],
      [bia, `${first}-elsewhere`],
      [bia, `${first}-archived`],
      [bia, `${first}-channel`],
      [bia, 'missing'],
    ] as const)
      expect(await codeOf(handOver(run, by, sessionId))).toBe('invalid_session')
    expect(await read(run)).toEqual(run)
    await handOver(run, bia, biaBot)
    await sweepWorkflows(later(11))
    // Ana wrote the step, so the wake-up does not count as asked by Bia.
    expect(await wakeUp(run)).toMatchObject({
      sessionId: biaBot,
      userId: bia,
      askedByOthers: true,
    })
  })

  test('pausing takes the wake-up back from the other Bot, and resuming calls it again', async () => {
    const run = await failedOnSecond()

    await handOver(run, bia, biaBot)
    await sweepWorkflows(later(11))
    const before = await wakeUp(run)

    await pauseRun(team, run._id.toHexString(), later(12), ana)
    expect(await reminders().findOne({ _id: before!._id })).toMatchObject({ status: 'cancelled' })
    await resumeRun(team, run._id.toHexString(), later(13), ana)
    await sweepWorkflows(later(14))
    expect(await wakeUp(run)).toMatchObject({ sessionId: biaBot, userId: bia })
  })

  test('only who writes to the Bot that has the step now may guide it', async () => {
    const run = await failedOnSecond()

    await handOver(run, bia, biaBot)
    await sweepWorkflows(later(11))
    await report(biaBot, bia, run, 'fail')
    const { version } = await read(run)
    const guided = (by: string) =>
      recover(
        team,
        run._id.toHexString(),
        by,
        { choice: 'retry', version, guidance: 'Go on', checked: true },
        later(20),
      )

    expect(await codeOf(guided(ana))).toBe('conversation_read_only')
    expect(await guided(bia)).toMatchObject({ status: 'queued', stepBots: [{ userId: bia }] })
  })

  test('a Bot that is gone, or left the project, makes the step fail with that reason', async () => {
    const run = await failedOnSecond()

    await handOver(run, bia, biaBot)
    await agentConversations().updateOne(
      { sessionId: biaBot },
      { $set: { mexericaProjectId: 'another' } },
    )
    await sweepWorkflows(later(11))
    expect(await read(run)).toMatchObject({
      status: 'paused',
      reason: 'stage_failed',
      failure: { stageKey: 'b', cause: 'bot_missing' },
    })
    await handOver(run, ana, first)
    await agentConversations().deleteOne({ sessionId: first })
    await sweepWorkflows(later(12))
    expect(await read(run)).toMatchObject({ failure: { cause: 'bot_missing' } })
    await handOver(run, ana, second)
    await sweepWorkflows(later(13))
    expect(await wakeUp(run)).toMatchObject({ sessionId: second })
  })

  test.each(LOSES_ACCESS)(
    'a person %s has no Bot woken by the step they took',
    async (_, lose, ends) => {
      const run = await failedOnSecond()
      const missing = {
        status: 'paused',
        reason: 'stage_failed',
        failure: { stageKey: 'b', cause: 'bot_missing' },
      }

      await handOver(run, bia, biaBot)
      await sweepWorkflows(later(11))
      const wake = (await wakeUp(run))!

      // Still theirs to run: the wake-up goes out.
      expect(await skipStaleWorkflowAlarm(wake, later(12))).toBe(false)
      await lose()
      expect(await skipStaleWorkflowAlarm(wake, later(13))).toBe(true)
      expect(await reminders().findOne({ _id: wake._id })).toMatchObject({ status: 'cancelled' })
      expect(await read(run)).toMatchObject(missing)
      // Trying again does not wake it either.
      const { version } = await read(run)

      await recover(
        team,
        run._id.toHexString(),
        ana,
        { choice: 'retry', version, checked: true },
        later(14),
      )
      await sweepWorkflows(later(15))
      expect(await read(run)).toMatchObject({ status: ends })
      expect(await reminders().countDocuments({ sessionId: biaBot, status: 'pending' })).toBe(0)
    },
  )

  test('a repair stays with its owner, where nobody else reads', async () => {
    const run = await failedOnSecond()

    await workflowRuns().updateOne(
      { _id: run._id },
      { $set: { repair: { ownerUserId: ana, steps: [] } as never } },
    )
    expect(await codeOf(handOver(run, bia, biaBot))).toBe('repair_needs_owner')
    await agentConversations().updateOne({ sessionId: second }, { $set: { participantIds: [bia] } })
    expect(await codeOf(handOver(run, ana, second))).toBe('repair_conversation_shared')
    await agentConversations().updateOne({ sessionId: second }, { $set: { participantIds: [] } })
    expect(await handOver(run, ana, second)).toMatchObject({ status: 'queued' })
  })

  test('a confirmed handoff carries the excerpt only to the matched wake', async () => {
    const run = await failedOnSecond()
    const moved = await handOver(run, ana, second)

    expect(moved.failureExcerpt).toMatchObject({ to: { sessionId: second, userId: ana } })
    expect(
      JSON.stringify(presentRun(moved, later(10), { userId: ana, canDecide: true })),
    ).not.toContain(`${first} says fail`)
    await sweepWorkflows(later(11))
    expect(await excerptForWake(run)).toContain(`${first} says fail`)
  })

  test('an Agent in a private conversation that cannot read the earlier report gets no excerpt', async () => {
    const run = await failedOnSecond()

    expect((await handOver(run, bia, biaBot)).failureExcerpt).toBeUndefined()
    await sweepWorkflows(later(11))
    expect(await excerptForWake(run)).toBe('')
  })

  test.each(['source access', 'destination audience', 'destination session'] as const)(
    'an already queued wake cannot prompt with the excerpt after a change to its %s',
    async (change) => {
      const run = await failedOnSecond()

      expect((await handOver(run, ana, second)).failureExcerpt).toBeDefined()
      await sweepWorkflows(later(11))
      if (change === 'source access')
        await agentConversations().updateOne(
          { sessionId: first },
          { $unset: { mexericaProjectId: '' } },
        )
      if (change === 'destination audience')
        await agentConversations().updateOne(
          { sessionId: second },
          { $set: { participantIds: [bia] } },
        )
      if (change === 'destination session')
        await workflowRuns().updateOne(
          { _id: run._id, 'stepBots.sessionId': second },
          { $set: { 'stepBots.$.sessionId': first } },
        )
      expect(await excerptForWake(run)).toBe('')
      expect((await read(run)).failureExcerpt).toBeUndefined()
    },
  )

  test('a turn held after a plugin read ends the step only from the Bot that has it', async () => {
    const run = await failedOnSecond()

    await handOver(run, ana, second)
    await sweepWorkflows(later(11))
    const { pendingEffectKey: effectKey } = await read(run)
    const args = { runId: run._id.toHexString(), effectKey, outcome: 'advance', summary: 'x' }
    const held = (sessionId: string) =>
      stageEndAfterRead({ teamId: team, sessionId, turnOrigin: 'trigger' }, STAGE_REPORT_TOOL, args)

    expect(await held(first)).toBeNull()
    expect(await held(second)).toMatchObject({ outcome: 'advance', summary: '' })
  })

  test.each(['retry', 'skip', 'handoff', 'resume'] as const)(
    '%s preserves a failed step’s restriction only in its original conversation',
    async (choice) => {
      const run = await failedOnSecond()
      const readAt = new Date(T0.getTime() - 8 * 24 * 60 * 60_000)

      await workflowRuns().updateOne(
        { _id: run._id },
        {
          $set: { 'failure.at': readAt, 'failure.summaryWithheld': true },
          $unset: { 'failure.said': '' },
        },
      )
      const id = run._id.toHexString()

      if (choice === 'resume') {
        expect(await codeOf(resumeRun(team, id, later(10), ana))).toBe(
          'workflow_repeat_check_required',
        )
        expect((await read(run)).failure).toBeDefined()
        expect(await mongoStore.sessionReadAt({ teamId: team, userId: ana }, first)).toBeUndefined()
        expect(
          await mongoStore.sessionReadAt({ teamId: team, userId: bia }, biaBot),
        ).toBeUndefined()
        expect(await mongoStore.sessionReadAt({ teamId: team, userId: bia }, first)).toBeUndefined()

        return
      }
      const resumed =
        choice === 'handoff'
          ? await handOver(run, bia, biaBot)
          : await recover(
              team,
              id,
              ana,
              { choice, version: run.version, ...(choice === 'retry' ? { checked: true } : {}) },
              later(10),
            )

      expect(resumed.failure).toBeUndefined()
      expect(await mongoStore.sessionReadAt({ teamId: team, userId: ana }, first)).toEqual(readAt)
      expect(await mongoStore.sessionReadAt({ teamId: team, userId: bia }, biaBot)).toBeUndefined()
      expect(await mongoStore.sessionReadAt({ teamId: team, userId: bia }, first)).toBeUndefined()
    },
    30_000,
  )

  test('others see that it was handed over, not to which conversation', async () => {
    const run = await handOver(await failedOnSecond(), bia, biaBot)
    const seenBy = (userId: string) =>
      presentRun(run, later(11), { userId, canDecide: true }).stepBots

    expect(seenBy(bia)).toEqual([{ stageKey: 'b', sessionId: biaBot }])
    expect(seenBy(ana)).toEqual([{ stageKey: 'b', sessionId: null }])
  })

  test('erasing an account leaves nothing of its Bot in the run of someone else', async () => {
    const run = await handOver(await failedOnSecond(), bia, biaBot)
    const entry = WORKFLOWS_TEAM_DATA.find((row) => row.collection === 'mexerica_workflow_runs')

    await entry!.eraseAccount!(bia)
    expect(JSON.stringify((await read(run)).stepBots)).not.toContain(biaBot)
    await sweepWorkflows(later(11))
    expect(await read(run)).toMatchObject({ failure: { cause: 'bot_missing' } })
  })
})
