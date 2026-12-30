// Cancelling a workflow run (MEP-1582) against MongoDB and the real reminders: the wake-up is taken
// back, one that escaped is refused on delivery, and a late result is kept without reopening the
// run. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { dispatchTask, taskMessageId } from '@/lib/agent/reminder-task'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { awaitQueuedTurn } from '@/routes/agent/run-registry'

import { removeAccess, seedProject } from './access-test-support'
import { recover } from './recovery'
import { recoveryFailure, repeatCheck } from './repetition'
import { cancelledStageView } from './cancel'
import { resetStageRunners, setStageRunners } from './ports'
import { workflowStageRunners } from './runners'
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
import { liveWorkflowSteps, skipStaleWorkflowAlarm, stageReminderKey } from './withdraw'

import type { StageDef } from './policy'
import type { WorkflowRun } from './store'

const teamId = new ObjectId()
const team = teamId.toHexString()
const userId = new ObjectId().toHexString()
const projectId = 'project-cancel'
const sessionId = `wf-cancel-${team}`
const now = () => new Date()

const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: 'Do the work',
})

async function clean() {
  await workflows().deleteMany({ teamId: team })
  await workflowRuns().deleteMany({ teamId: team })
  await reminders().deleteMany({ userId })
}

const read = async (run: WorkflowRun) => (await workflowRuns().findOne({ _id: run._id }))!
const wakeUp = (effectKey: string) =>
  reminders().findOne({ userId, dedupeKey: stageReminderKey(effectKey) })

/** A run whose first agent step was dispatched, so its wake-up waits in the reminders. */
async function dispatched(): Promise<{ run: WorkflowRun; id: string; key: string }> {
  const definition = await createWorkflow(
    team,
    projectId,
    userId,
    { name: 'Cancel', sessionId, stages: [agent('first'), agent('second')] },
    now(),
  )
  const run = await startRun(
    { teamId: team, projectId, workflowId: definition._id.toHexString(), startedBy: userId },
    now(),
  )

  await sweepWorkflows(now())

  return { run, id: run._id.toHexString(), key: `${run._id.toHexString()}:first:0` }
}

/** What the delivery does first: it claims the reminder, so nobody can take it back any more. */
async function claim(key: string) {
  const claimed = await reminders().findOneAndUpdate(
    { userId, dedupeKey: stageReminderKey(key), status: 'pending' },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  )

  return claimed!
}

/** The Bot was woken and works on the step. */
async function deliver(key: string) {
  await claim(key)
  await reminders().updateOne(
    { userId, dedupeKey: stageReminderKey(key) },
    { $set: { status: 'delivered' } },
  )
}

const report = (id: string, key: string, output: string) =>
  reportAgentResult(team, id, key, 'advance', output, 40, undefined, now())

describe.skipIf(!process.env.TEST_MONGODB_URI)('cancelling a workflow run', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupWorkflowIndexes()
    await seedProject(team, projectId, userId)
    await teams().insertOne({
      _id: teamId,
      name: 'cancel-test',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      createdAt: now(),
      updatedAt: now(),
      members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: now() }],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      teamId: team,
      userId,
      mexericaProjectId: projectId,
      title: 'Cancel',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: now(),
      lastActiveAt: now(),
    })
  })
  beforeEach(async () => {
    await clean()
    setStageRunners(workflowStageRunners())
  })
  afterAll(async () => {
    await clean()
    await agentConversations().deleteOne({ sessionId })
    await removeAccess(team)
    resetStageRunners()
    await closeDb()
  })

  test('takes the wake-up back, so the Bot never starts', async () => {
    const { run, id, key } = await dispatched()

    expect((await wakeUp(key))?.status).toBe('pending')
    const cancelled = await cancelRun(team, id, now(), userId)

    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.cancelledStage?.settled).toBe('not_started')
    expect((await wakeUp(key))?.status).toBe('cancelled')
    await sweepWorkflows(now())
    expect(await read(run)).toMatchObject({ status: 'cancelled', stageIndex: 0 })
    expect(await reminders().countDocuments({ userId })).toBe(1)
  })

  test('deciding to cancel takes the wake-up back too', async () => {
    const { id, key } = await dispatched()

    await decide(team, id, userId, 'cancel', true, now())
    expect((await wakeUp(key))?.status).toBe('cancelled')
  })

  test('a Bot already working may still finish, and its result is kept once', async () => {
    const { run, id, key } = await dispatched()

    await deliver(key)
    const cancelled = await cancelRun(team, id, now(), userId)

    expect(cancelled.cancelledStage?.effectKey).toBe(key)
    expect(cancelledStageView(cancelled.cancelledStage, now())).toBe('may_finish')
    expect(cancelledStageView(cancelled.cancelledStage, new Date(Date.now() + 3_600_000))).toBe(
      'no_answer',
    )
    const late = await report(id, key, 'Late work')

    expect(late).toMatchObject({
      status: 'cancelled',
      stageIndex: 0,
      tokens: 40,
      lastOutput: 'Late work',
    })
    expect(late?.cancelledStage?.settled).toBe('finished')
    expect(late?.receipts ?? []).toEqual([])
    expect(late?.history.at(-1)).toMatchObject({
      from: 'cancelled',
      to: 'cancelled',
      stageKey: 'first',
      outcome: 'advance',
    })
    await report(id, key, 'Again')
    expect(await read(run)).toMatchObject({
      status: 'cancelled',
      tokens: 40,
      lastOutput: 'Late work',
    })
  })

  test('another key or another team never writes on a cancelled run', async () => {
    const { run, id, key } = await dispatched()

    await claim(key)
    await cancelRun(team, id, now(), userId)
    await reportAgentResult(team, id, `${id}:second:0`, 'advance', 'x', 9, undefined, now())
    await reportAgentResult(
      new ObjectId().toHexString(),
      id,
      key,
      'advance',
      'x',
      9,
      undefined,
      now(),
    )
    expect(await read(run)).toMatchObject({ tokens: 0, cancelledStage: { effectKey: key } })
  })

  test('a wake-up claimed while the run was cancelled is refused on delivery', async () => {
    const { run, id, key } = await dispatched()
    const claimed = await claim(key)

    expect(await skipStaleWorkflowAlarm(claimed, now())).toBe(false)
    expect((await cancelRun(team, id, now(), userId)).cancelledStage?.settled).toBeUndefined()
    expect(await skipStaleWorkflowAlarm(claimed, now())).toBe(true)
    expect((await wakeUp(key))?.status).toBe('cancelled')
    expect((await read(run)).cancelledStage?.settled).toBe('not_started')
  })

  test('a second delivery attempt starts nothing but still says the Bot may be working', async () => {
    const { run, id, key } = await dispatched()

    await claim(key)
    const again = await claim(key)

    await cancelRun(team, id, now(), userId)
    expect(await skipStaleWorkflowAlarm(again, now())).toBe(true)
    expect((await read(run)).cancelledStage).toMatchObject({ effectKey: key })
    expect((await read(run)).cancelledStage?.settled).toBeUndefined()
  })

  test('a wake-up written after the cancel is refused on delivery', async () => {
    const { run, id, key } = await dispatched()

    await reminders().deleteMany({ userId })
    const before = await read(run)

    expect((await cancelRun(team, id, now(), userId)).cancelledStage?.settled).toBeUndefined()
    await workflowStageRunners().agentStep(before, agent('first') as never, key)
    expect(await skipStaleWorkflowAlarm(await claim(key), now())).toBe(true)
    expect((await read(run)).cancelledStage?.settled).toBe('not_started')
  })

  test('pausing takes the wake-up back, and a cancel after it says the step did not start', async () => {
    const { id, key } = await dispatched()

    await pauseRun(team, id, now(), userId)
    expect((await wakeUp(key))?.status).toBe('cancelled')
    const cancelled = await cancelRun(team, id, now(), userId)

    expect(cancelled.cancelledStage?.settled).toBe('not_started')
  })

  test('a cancel after pausing a Bot at work says the step may still finish', async () => {
    const { id, key } = await dispatched()

    await deliver(key)
    await pauseRun(team, id, now(), userId)
    const cancelled = await cancelRun(team, id, now(), userId)

    expect(cancelled.cancelledStage?.settled).toBeUndefined()
    expect(await report(id, key, 'Late work')).toMatchObject({
      status: 'cancelled',
      lastOutput: 'Late work',
      cancelledStage: { settled: 'finished' },
    })
  })

  test('an unavailable wake-up record leaves the result uncertain', async () => {
    const { id } = await dispatched()
    const paused = await pauseRun(team, id, now(), userId)
    const look = spyOn(Collection.prototype, 'findOne').mockRejectedValueOnce(
      new Error('connection lost'),
    )

    try {
      expect(await recoveryFailure(paused)).toMatchObject({ cause: 'interrupted' })
    } finally {
      look.mockRestore()
    }
    expect(await recoveryFailure(paused)).toBeUndefined()
  })

  test('resuming after delivery needs a new decision, and the old wake-up no longer counts', async () => {
    const { run, id, key } = await dispatched()

    await deliver(key)
    const old = (await wakeUp(key))!

    const paused = await pauseRun(team, id, now(), userId)

    await expect(resumeRun(team, id, now(), userId)).rejects.toMatchObject({
      code: 'workflow_repeat_check_required',
    })
    const failure = await recoveryFailure(paused)

    expect(failure?.cause).toBe('interrupted')
    await recover(team, id, userId, {
      choice: 'retry',
      version: paused.version,
      repeat: repeatCheck(paused, failure, 'retry'),
    })
    await sweepWorkflows(now())
    const again = await read(run)

    expect(again).toMatchObject({ status: 'running', attempt: 0, round: 1 })
    expect(again.pendingEffectKey).toBe(`${key}:r1`)
    expect((await wakeUp(`${key}:r1`))?.status).toBe('pending')
    expect(await skipStaleWorkflowAlarm(old, now())).toBe(true)
    expect(await skipStaleWorkflowAlarm(await claim(`${key}:r1`), now())).toBe(false)
    await report(id, key, 'Old turn')
    expect(await read(run)).toMatchObject({ status: 'running', stageIndex: 0 })
    await report(id, `${key}:r1`, 'New turn')
    expect(await read(run)).toMatchObject({ stageIndex: 1, lastOutput: 'New turn' })
  })

  test('cancelling and claiming the wake-up at once ends in exactly one of the two', async () => {
    for (let round = 0; round < 10; round += 1) {
      const { run, id, key } = await dispatched()
      const [claimed] = await Promise.all([
        reminders().findOneAndUpdate(
          { userId, dedupeKey: stageReminderKey(key), status: 'pending' },
          { $inc: { attempts: 1 } },
          { returnDocument: 'after' },
        ),
        cancelRun(team, id, now(), userId),
      ])

      if (claimed) expect(await skipStaleWorkflowAlarm(claimed, now())).toBe(true)
      expect((await wakeUp(key))?.status).toBe('cancelled')
      expect((await read(run)).cancelledStage?.settled).toBe('not_started')
      await clean()
    }
  })

  test('a step queued behind a busy conversation starts no turn once its run is cancelled', async () => {
    const turns: string[][] = []

    installTurnRunner({
      hasActiveAgentRunForSession: async () => false,
      claimAgentRunForSession: async () => () => {},
      claimAgentRunOrEnqueue: async (args) => {
        await enqueuePendingUserMessage(args.userId, args.sessionId, args.message)

        return { mode: 'queued' }
      },
      runAgentForTrigger: async ({ messages }) => {
        turns.push(messages.filter((row) => row.role === 'user').map((row) => row.id))

        return { status: 'completed' }
      },
    })
    try {
      const gone = await dispatched()
      const goneAlarm = await claim(gone.key)

      await dispatchTask(goneAlarm, now())
      expect((await wakeUp(gone.key))?.status).toBe('delivered')
      const cancelled = await cancelRun(team, gone.id, now(), userId)

      expect(cancelledStageView(cancelled.cancelledStage, now())).toBe('may_finish')
      const live = await dispatched()
      const liveAlarm = await claim(live.key)

      await dispatchTask(liveAlarm, now())
      for (let turn = 0; turn < 3; turn += 1) await startQueuedTurn(userId, sessionId)

      expect(turns.flat()).toEqual([taskMessageId(liveAlarm)])
      expect((await read(gone.run)).cancelledStage?.settled).toBe('not_started')
      expect((await read(live.run)).status).toBe('running')
    } finally {
      resetTurnRunner()
      await clearPendingUserMessages(userId, sessionId)
    }
  })

  test('a channel message does not carry a cancelled step into its own turn', async () => {
    installTurnRunner({
      claimAgentRunOrEnqueue: async (args) => {
        await enqueuePendingUserMessage(args.userId, args.sessionId, args.message)

        return { mode: 'queued' }
      },
    })
    try {
      const gone = await dispatched()

      await dispatchTask(await claim(gone.key), now())
      const live = await dispatched()
      const liveAlarm = await claim(live.key)

      await dispatchTask(liveAlarm, now())
      const own = buildPendingUserMessage({
        renderedText: 'Hello',
        source: 'slack.thread',
        actorUserId: userId,
      })

      await enqueuePendingUserMessage(userId, sessionId, own)
      await cancelRun(team, gone.id, now(), userId)
      const turn = await awaitQueuedTurn({ userId, sessionId, messageId: own.id })

      if (turn.mode !== 'run') throw new Error(turn.mode)
      turn.release()
      expect(turn.carried.map((message) => message.id)).toEqual([taskMessageId(liveAlarm)])
      expect((await read(gone.run)).cancelledStage?.settled).toBe('not_started')
    } finally {
      resetTurnRunner()
      await clearPendingUserMessages(userId, sessionId)
    }
  })

  test('a failed look at the queued steps loses no message', async () => {
    const { key } = await dispatched()
    const reminderId = (await wakeUp(key))!._id.toHexString()
    const alarm = buildPendingUserMessage({
      renderedText: 'Step',
      source: 'agent.resource',
      actorUserId: userId,
      metadata: systemSender(`${SCHEDULED_WORK_SENDER}${reminderId}`, 'Scheduled work'),
    })
    const own = buildPendingUserMessage({
      renderedText: 'Hello',
      source: 'slack.thread',
      actorUserId: userId,
    })
    const look = spyOn(Collection.prototype, 'find').mockImplementation(() => {
      throw new Error('connection lost')
    })

    try {
      expect(await liveWorkflowSteps([alarm, own])).toEqual([alarm, own])
      expect(look).toHaveBeenCalled()
    } finally {
      look.mockRestore()
    }
  })

  test('a repeated delivery refused during a pause still counts as one the Bot may have got', async () => {
    const { id, key } = await dispatched()

    await claim(key)
    await pauseRun(team, id, now(), userId)
    expect(await skipStaleWorkflowAlarm(await claim(key), now())).toBe(true)
    const cancelled = await cancelRun(team, id, now(), userId)

    expect(cancelledStageView(cancelled.cancelledStage, now())).toBe('may_finish')
    expect(await report(id, key, 'Late work')).toMatchObject({
      tokens: 40,
      lastOutput: 'Late work',
    })
  })

  test('a result that arrives while the run is cancelled is never lost', async () => {
    for (let round = 0; round < 15; round += 1) {
      const { run, id, key } = await dispatched()

      await deliver(key)
      await Promise.all([
        report(id, key, 'Finished work'),
        cancelRun(team, id, now(), userId).catch(() => null),
      ])
      expect(await read(run)).toMatchObject({ tokens: 40, lastOutput: 'Finished work' })
      await clean()
    }
  })

  test('other alarms are none of its business', async () => {
    const base = { _id: new ObjectId(), kind: 'alarm' as const, teamId: team, attempts: 1 }

    expect(await skipStaleWorkflowAlarm({ ...base, dedupeKey: 'loop-1' }, now())).toBe(false)
    expect(await skipStaleWorkflowAlarm({ ...base, dedupeKey: 'wf-custom' }, now())).toBe(false)
    expect(await skipStaleWorkflowAlarm(base, now())).toBe(false)
  })
})
