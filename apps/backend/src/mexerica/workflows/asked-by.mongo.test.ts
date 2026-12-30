// Whose request the steps of a run are, against MongoDB: from the wake-up the run really schedules to
// whether its turn may use the Chrome of the Bot's owner. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { triggerMetadata } from '@/lib/agent/trigger-executor'
import { closeDb, connectDb } from '@/lib/db'
import { askedByOwner, stampChromeAsk } from '@/mexerica/chrome-extension/asker'

import { removeAccess, seedProject, seedTeam } from './access-test-support'
import { resetStageRunners, setStageRunners } from './ports'
import { recover } from './recovery'
import { repeatCheck } from './repetition'
import { workflowStageRunners } from './runners'
import { createWorkflow, decide, pauseRun, resumeRun, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'
import { STAGE_REPORT_TOOL, START_TOOL, workflowToolModule } from './tools'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { StageDef } from './policy'

const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const projectId = `project-asked-by-${team}`
const bot = `wf-asked-${team}`
const T0 = new Date()
const later = (seconds: number) => new Date(T0.getTime() + seconds * 1000)
let turns = 0

const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: `Do ${key}`,
})
const approval: StageDef = {
  key: 'ok',
  title: 'ok',
  kind: 'human_approval',
  timeoutMinutes: 10,
  prompt: 'Go on?',
}

const read = async (id: string) => (await workflowRuns().findOne({ _id: new ObjectId(id) }))!

async function startTurn(...messages: MessageMetadata[]) {
  const turnKey = `turn-${String(++turns)}`

  await agentConversations().updateOne(
    { sessionId: bot },
    { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
  )
  await stampChromeAsk(
    { sessionId: bot, teamId: team, turnKey, userId: ana },
    messages.map((metadata) => ({ metadata })),
  )
}

const endTurn = () =>
  agentConversations().updateOne(
    { sessionId: bot },
    { $unset: { 'claudeCodePreviewContext.activeTurnKey': '' } },
  )
const wrote = (id: string): MessageMetadata => ({
  version: 1,
  sender: { type: 'user', id, displayName: id },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
})
const reaches = () => askedByOwner({ userId: ana, sessionId: bot })

/** Opens the turn of the step the run waits on, and whether it reaches the owner's Chrome. */
async function stepReaches(id: string, ...joined: MessageMetadata[]) {
  const { pendingEffectKey } = await read(id)
  const wake = await reminders().findOne({ dedupeKey: `wf-${pendingEffectKey ?? ''}` })

  await startTurn(
    systemSender(`${SCHEDULED_WORK_SENDER}${wake!._id.toHexString()}`, 'Step'),
    ...joined,
  )

  return reaches()
}

/** Later turns pushed the earlier requests out of what the conversation keeps. */
async function forgetAsks() {
  await agentConversations().updateOne({ sessionId: bot }, { $unset: { mexericaChromeAsks: '' } })
}

const tools = () =>
  workflowToolModule(true).handlers({ userId: ana, teamId: team, sessionId: bot, locale: 'en' })

async function report(id: string, outcome: string) {
  const { pendingEffectKey } = await read(id)

  await tools()[STAGE_REPORT_TOOL]!({
    runId: id,
    effectKey: pendingEffectKey,
    outcome,
    summary: 'Said',
  })
  await endTurn()
}

const define = async (stages: StageDef[]) =>
  (
    await createWorkflow(team, projectId, ana, { name: 'W', sessionId: bot, stages }, T0)
  )._id.toHexString()

async function started(stages: StageDef[], startedBy: string) {
  const workflowId = await define(stages)
  const run = await startRun({ teamId: team, projectId, workflowId, startedBy }, T0)

  await sweepWorkflows(later(1))

  return run._id.toHexString()
}

const clean = async () => {
  await workflows().deleteMany({ teamId: team })
  await workflowRuns().deleteMany({ teamId: team })
  await reminders().deleteMany({ teamId: team })
  await agentConversations().deleteMany({ teamId: team })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('whose request a workflow step is', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupWorkflowIndexes()
    await seedTeam(team, [ana, bia])
    await seedProject(team, projectId, ana)
  })
  beforeEach(async () => {
    await clean()
    await agentConversations().insertOne({
      sessionId: bot,
      teamId: team,
      userId: ana,
      mexericaProjectId: projectId,
      title: bot,
      generalAccess: 'none',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: T0,
      lastActiveAt: T0,
    } as never)
    setStageRunners(workflowStageRunners())
  })
  afterAll(async () => {
    await clean()
    await removeAccess(team)
    resetStageRunners()
    await closeDb()
  })

  test('every step of a run follows who started it', async () => {
    for (const [by, expected] of [
      [ana, true],
      [bia, false],
    ] as const) {
      const id = await started([agent('a'), agent('b')], by)

      expect(await stepReaches(id)).toBe(expected)
      await report(id, 'advance')
      await sweepWorkflows(later(2))
      expect(await stepReaches(id)).toBe(expected)
      await endTurn()
      await forgetAsks()
    }
  })

  test.each([
    [ana, true],
    [bia, false],
  ])('approving, trying again and resuming count as asking (%#)', async (by, expected) => {
    const approved = await started([approval, agent('a')], ana)

    await decide(team, approved, by, 'approve', true, later(2))
    await sweepWorkflows(later(3))
    expect(await stepReaches(approved)).toBe(expected)
    await report(approved, 'fail')
    await forgetAsks()

    const failed = await started([agent('a')], ana)

    expect(await stepReaches(failed)).toBe(true)
    await report(failed, 'fail')
    const run = await read(failed)

    await recover(
      team,
      failed,
      by,
      {
        choice: 'retry',
        version: run.version,
        repeat: repeatCheck(run, run.failure, 'retry'),
      },
      later(4),
    )
    await sweepWorkflows(later(5))
    expect(await stepReaches(failed)).toBe(expected)
    await endTurn()
    await forgetAsks()

    const paused = await started([agent('a')], ana)

    await pauseRun(team, paused, later(6), bia)
    await resumeRun(team, paused, later(7), by)
    await sweepWorkflows(later(8))
    expect(await stepReaches(paused)).toBe(expected)
  })

  test('a run its Bot starts follows who asked for it, however later it wakes', async () => {
    for (const [by, expected] of [
      [ana, true],
      [bia, false],
    ] as const) {
      const workflowId = await define([approval, agent('a')])

      await startTurn(wrote(by))
      await tools()[START_TOOL]!({ workflowId })
      await endTurn()
      await forgetAsks()
      const run = await workflowRuns().findOne({ workflowId: new ObjectId(workflowId) })
      const id = run!._id.toHexString()

      await sweepWorkflows(later(1))
      await decide(team, id, ana, 'approve', true, later(2))
      await sweepWorkflows(later(3))
      expect(await stepReaches(id)).toBe(expected)
      await endTurn()
      await forgetAsks()
    }
  })

  test('what a teammate added to a step stays with the steps that read its result', async () => {
    const id = await started([agent('a'), approval, agent('b')], ana)

    expect(await stepReaches(id, wrote(bia))).toBe(false)
    await report(id, 'advance')
    await forgetAsks()
    await sweepWorkflows(later(2))
    await decide(team, id, ana, 'approve', true, later(3))
    await sweepWorkflows(later(4))
    expect(await stepReaches(id)).toBe(false)
  })

  test.each([
    ['none', undefined],
    ['view', 'Said'],
  ] as const)(
    'marking the failed step as done honors the source audience (%s)',
    async (generalAccess, output) => {
      const id = await started([agent('a'), agent('b')], ana)

      await agentConversations().updateOne({ sessionId: bot }, { $set: { generalAccess } })
      expect(await stepReaches(id, wrote(bia))).toBe(false)
      await report(id, 'fail')
      await forgetAsks()
      const { version } = await read(id)

      await recover(team, id, ana, { choice: 'confirm', version }, later(3))
      await sweepWorkflows(later(4))
      expect(await read(id)).toMatchObject({ setAside: [{ stageKey: 'a', choice: 'confirm' }] })
      expect((await read(id)).lastOutput).toBe(output)
      expect(await stepReaches(id)).toBe(false)
    },
  )

  test('an automation is its owner’s request, except when something outside fires it', async () => {
    const trigger = { _id: new ObjectId(), teamId: team, userId: ana, name: 'Automation' } as never

    for (const [kind, expected] of [
      ['scheduled', true],
      ['manual', true],
      ['webhook', false],
      ['event', false],
    ] as const) {
      await startTurn(triggerMetadata(trigger, kind))
      expect(await reaches()).toBe(expected)
    }
  })
})
