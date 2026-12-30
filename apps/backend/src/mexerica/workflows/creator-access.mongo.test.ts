// Workflows (MEP-1878) against MongoDB: whoever created a workflow loses access to its project, and
// the project itself goes. The wake-ups and the sweep are the real ones. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { projects } from '@/mexerica/projects/store'

import { removeAccess, seedProject, seedTeam } from './access-test-support'
import { resetStageRunners, setStageRunners } from './ports'
import { recover } from './recovery'
import { workflowStageRunners } from './runners'
import { createWorkflow, pauseRun, reportAgentResult, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'
import { skipStaleWorkflowAlarm } from './withdraw'

import type { StageDef } from './policy'
import type { WorkflowRun } from './store'

const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const projectId = `project-creator-${team}`
const anaBot = `wf-creator-${team}-ana`
const biaBot = `wf-creator-${team}-bia`
const T0 = new Date()
const later = (seconds: number) => new Date(T0.getTime() + seconds * 1000)

const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: `Do ${key}`,
})
const conversation = (sessionId: string, userId: string) => ({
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
})
const read = async (run: WorkflowRun) => (await workflowRuns().findOne({ _id: run._id }))!
const wakeUp = async (run: WorkflowRun) =>
  reminders().findOne({ dedupeKey: `wf-${(await read(run)).pendingEffectKey ?? ''}` })

/** Bia creates the workflow; Ana, who made the project, stays in it. */
const create = () =>
  createWorkflow(
    team,
    projectId,
    bia,
    { name: 'Two', sessionId: biaBot, maxConcurrentRuns: 5, stages: [agent('a'), agent('b')] },
    T0,
  )
const start = (workflowId: ObjectId) =>
  startRun({ teamId: team, projectId, workflowId: workflowId.toHexString(), startedBy: ana }, T0)

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise

    return null
  } catch (error) {
    return (error as { code?: string }).code
  }
}

const LOSES_ACCESS: [string, () => Promise<unknown>][] = [
  [
    'taken off the project',
    () => projects().updateOne({ _id: projectId }, { $set: { visibility: 'members' } }),
  ],
  [
    'made a viewer',
    () =>
      teams().updateOne(
        { _id: new ObjectId(team), 'members.userId': new ObjectId(bia) },
        { $set: { 'members.$.role': 'VIEWER' } },
      ),
  ],
  [
    'whose conversation was archived',
    () => agentConversations().updateOne({ sessionId: biaBot }, { $set: { archivedAt: T0 } }),
  ],
  [
    'whose target is no longer an Agent conversation',
    () => agentConversations().updateOne({ sessionId: biaBot }, { $set: { kind: 'channel' } }),
  ],
  [
    'whose Bot left the project',
    () =>
      agentConversations().updateOne({ sessionId: biaBot }, { $unset: { mexericaProjectId: '' } }),
  ],
]
const clean = async () => {
  await workflows().deleteMany({ teamId: team })
  await workflowRuns().deleteMany({ teamId: team })
  await reminders().deleteMany({ teamId: team })
  await agentConversations().deleteMany({ teamId: team })
  await removeAccess(team)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a workflow whose creator loses access', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupWorkflowIndexes()
  })
  beforeEach(async () => {
    await clean()
    await seedTeam(team, [ana, bia])
    await seedProject(team, projectId, ana)
    await agentConversations().insertMany([
      conversation(anaBot, ana),
      conversation(biaBot, bia),
    ] as never)
    setStageRunners(workflowStageRunners())
  })
  afterAll(async () => {
    await clean()
    resetStageRunners()
    await closeDb()
  })

  test.each(LOSES_ACCESS)(
    'a creator %s has no Bot woken, and someone else goes on',
    async (_, lose) => {
      const { _id } = await create()
      const [waiting, next] = [await start(_id), await start(_id)]
      const missing = { status: 'paused', failure: { cause: 'bot_missing' } }

      await sweepWorkflows(later(1))
      const wake = (await wakeUp(waiting))!

      expect(wake).toMatchObject({ sessionId: biaBot, userId: bia })
      expect(await skipStaleWorkflowAlarm(wake, later(2))).toBe(false)
      await lose()
      // The wake-up already created is not delivered.
      expect(await skipStaleWorkflowAlarm(wake, later(3))).toBe(true)
      expect(await read(waiting)).toMatchObject(missing)
      // The step after the one already running does not wake it either.
      const { pendingEffectKey } = await read(next)

      await reportAgentResult(team, next._id.toHexString(), pendingEffectKey!, 'advance', 'ok', 1)
      await sweepWorkflows(later(4))
      expect(await read(next)).toMatchObject({ ...missing, stageIndex: 1 })
      // No new run starts, and nothing of one is left.
      expect(await codeOf(start(_id))).toBe('workflow_creator_without_access')
      expect(await workflowRuns().countDocuments({ teamId: team })).toBe(2)
      // Ana goes on with a Bot of her own.
      const { version } = await read(next)

      await recover(
        team,
        next._id.toHexString(),
        ana,
        { choice: 'handoff', version, sessionId: anaBot },
        later(5),
      )
      await sweepWorkflows(later(6))
      expect(await wakeUp(next)).toMatchObject({ sessionId: anaBot, userId: ana })
    },
  )

  test('a deleted project ends its open runs and keeps its workflows', async () => {
    const definition = await create()
    const [running, paused] = [await start(definition._id), await start(definition._id)]

    await sweepWorkflows(later(1))
    const wake = (await wakeUp(running))!

    await pauseRun(team, paused._id.toHexString(), later(2), ana)
    const queued = await start(definition._id)

    await projects().deleteOne({ _id: projectId })
    await sweepWorkflows(later(3))
    for (const run of [running, paused, queued])
      expect(await read(run)).toMatchObject({ status: 'cancelled' })
    expect(await reminders().findOne({ _id: wake._id })).toMatchObject({ status: 'cancelled' })
    expect(await workflows().findOne({ _id: definition._id })).toEqual(definition)
    expect(await codeOf(start(definition._id))).toBe('workflow_creator_without_access')
  })

  test('the runs of other projects go on', async () => {
    const run = await start((await create())._id)

    await sweepWorkflows(later(1))
    await sweepWorkflows(later(2))
    expect(await read(run)).toMatchObject({ status: 'running', stageIndex: 0 })
  })
})
