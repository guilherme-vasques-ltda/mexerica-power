// Workflows (MEP-1389) real runners against MongoDB: one reminder per agent effect key and
// non-waking notices in the workflow's conversation. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { removeAccess, seedProject } from './access-test-support'
import { resetStageRunners } from './ports'
import { workflowStageRunners } from './runners'
import { createWorkflow, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'

import type { AgentStepStage, NotifyStage, StageDef } from './policy'

const teamId = new ObjectId()
const team = teamId.toHexString()
const userId = new ObjectId().toHexString()
const projectId = 'project-runner'
const sessionId = `wf-runner-${team}`
const T0 = new Date('2026-12-20T12:00:00.000Z')

const agent = (key: string): StageDef => ({
  key,
  title: 'Work',
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: 'Do the work',
})

const notify = (key: string): StageDef => ({
  key,
  title: 'Tell',
  kind: 'notify',
  timeoutMinutes: 5,
  message: 'All done',
})

const create = (stages: StageDef[]) =>
  createWorkflow(team, projectId, userId, { name: 'Runner', sessionId, stages }, T0)

const start = (workflowId: ObjectId) =>
  startRun({ teamId: team, projectId, workflowId: workflowId.toHexString(), startedBy: userId }, T0)

describe.skipIf(!process.env.TEST_MONGODB_URI)('workflow runners', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupWorkflowIndexes()
    await seedProject(team, projectId, userId)
    await teams().deleteOne({ _id: teamId })
    await teams().insertOne({
      _id: teamId,
      name: 'runner-test',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      createdAt: T0,
      updatedAt: T0,
      members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: T0 }],
    } as never)
    await conversation()
  })
  beforeEach(async () => {
    await workflows().deleteMany({ teamId: team })
    await workflowRuns().deleteMany({ teamId: team })
    await reminders().deleteMany({ userId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteOne({ sessionId })
    await conversation()
    resetStageRunners()
  })
  afterAll(async () => {
    await workflows().deleteMany({ teamId: team })
    await workflowRuns().deleteMany({ teamId: team })
    await reminders().deleteMany({ userId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteOne({ sessionId })
    await teams().deleteOne({ _id: teamId })
    await removeAccess(team)
    resetStageRunners()
    await closeDb()
  })

  async function conversation() {
    await agentConversations().insertOne({
      sessionId,
      teamId: team,
      userId,
      mexericaProjectId: projectId,
      title: 'Runner',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: T0,
      lastActiveAt: T0,
    })
  }

  test('agentStep creates exactly one reminder per effect key, even when dispatched twice', async () => {
    const definition = await create([agent('work')])
    const run = await start(definition._id)
    const effectKey = `${run._id.toHexString()}:work:0`
    const stage = definition.stages[0] as AgentStepStage
    const runners = workflowStageRunners()

    expect(await runners.agentStep(run, stage, effectKey)).toEqual({ started: true })
    expect(await runners.agentStep(run, stage, effectKey)).toEqual({ started: true })
    const rows = await reminders()
      .find({ userId, dedupeKey: `wf-${effectKey}` })
      .toArray()

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      userId,
      teamId: team,
      sessionId,
      kind: 'alarm',
      status: 'pending',
    })
    expect(rows[0]!.dueAt.getTime()).toBeGreaterThan(Date.now())
    expect(rows[0]!.text).toContain(run._id.toHexString())
    expect(rows[0]!.text).toContain(effectKey)
    expect(rows[0]!.text).toContain('workflow_stage_report')
  })

  test('the longest instructions reach the Bot whole, next to the longest guidance', async () => {
    const instructions = `${'i'.repeat(1984)} Do not send it.`
    const definition = await create([{ ...agent('work'), instructions } as StageDef])
    const run = await start(definition._id)
    const effectKey = `${run._id.toHexString()}:work:0`
    const runners = workflowStageRunners()
    const guidance = 'g'.repeat(500)

    expect(
      await runners.agentStep(
        { ...run, guidance, input: 'x'.repeat(4000) },
        definition.stages[0] as AgentStepStage,
        effectKey,
      ),
    ).toEqual({ started: true })
    const row = await reminders().findOne({ userId, dedupeKey: `wf-${effectKey}` })

    expect(row?.text).toContain(`Instructions:\n${instructions}\n`)
    expect(row?.text).toContain(guidance)
    await expect(
      create([{ ...agent('work'), instructions: `${instructions}!` } as StageDef]),
    ).rejects.toThrow()
  })

  test('the wake-up carries the guidance and says which step before it was skipped', async () => {
    const definition = await create([agent('first'), agent('second')])
    const run = await start(definition._id)
    const effectKey = `${run._id.toHexString()}:second:0`

    await workflowStageRunners().agentStep(
      {
        ...run,
        stageIndex: 1,
        guidance: 'Only the summary',
        lastOutput: 'broken draft',
        lastOutputStage: 'first',
        setAside: [{ stageKey: 'first', choice: 'skip', by: userId, at: T0 }],
      },
      definition.stages[1] as AgentStepStage,
      effectKey,
    )
    const row = await reminders().findOne({ userId, dedupeKey: `wf-${effectKey}` })

    expect(row?.text).toContain('Only the summary')
    expect(row?.text).toContain('Skipped by a person, so there is no result: "Work".')
    expect(row?.text).not.toContain('broken draft')
  })

  test('notify writes a stable system message without waking the Bot', async () => {
    const definition = await create([notify('tell')])
    const run = await start(definition._id)
    const effectKey = `${run._id.toHexString()}:tell:0`
    const runners = workflowStageRunners()
    const stage = definition.stages[0] as NotifyStage

    expect(await runners.notify(run, stage, effectKey)).toEqual({ outcome: 'advance' })
    expect(await runners.notify(run, stage, effectKey)).toEqual({ outcome: 'advance' })
    const messages = await agentMessages().find({ sessionId }).toArray()

    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ messageId: `workflow-notice:${effectKey}`, role: 'user' })
    expect(JSON.stringify(messages[0]!.parts)).toContain('All done')
    expect(messages[0]!.metadata?.sender).toMatchObject({ type: 'system', id: 'mexerica:workflow' })
  })

  test('notify blocks with conversation_missing when the conversation is gone', async () => {
    const definition = await create([notify('tell')])
    const run = await start(definition._id)
    const stage = definition.stages[0] as NotifyStage

    await agentConversations().deleteOne({ sessionId })
    expect(
      await workflowStageRunners().notify(run, stage, `${run._id.toHexString()}:tell:0`),
    ).toEqual({ outcome: 'block', reason: 'conversation_missing' })
  })
})
