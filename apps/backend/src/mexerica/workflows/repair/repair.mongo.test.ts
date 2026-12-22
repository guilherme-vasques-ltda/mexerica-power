// Workflows (MEP-1627): repairs against MongoDB, first with a stand-in target that fails at each
// point, then with a real automation. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { systemSender } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { recordTriggerRan, runDeps } from '@/lib/agent/trigger-missed-runs'
import { updateTrigger } from '@/lib/agent/trigger-service/update'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { larkAgentThreads } from '@/lib/lark/agent-bot-store'
import { listBergaAttention } from '@/mexerica/berga/attention'
import { projects } from '@/mexerica/projects/store'
import { recordTriggerFailure } from '@/mexerica/trigger-auto-pause'
import { recordGoodRun } from '@/mexerica/trigger-good-run'

import { defaultStageRunners, resetStageRunners, setStageRunners } from '../ports'
import {
  cancelRun,
  createWorkflow,
  decide,
  pauseRun,
  reportAgentResult,
  resumeRun,
  startRun,
} from '../service'
import { workflowStageRunners } from '../runners'
import { setupWorkflowIndexes, workflowRuns, workflows } from '../store'
import { sweepWorkflows } from '../sweeper'
import { liveWorkflowSteps, skipStaleWorkflowAlarm, stageReminderKey } from '../withdraw'

import { repairAction, resetRepairActions, setRepairActions } from './actions'
import { LEASE_MS, PROOF_MS, RETRY_MS } from './clock'

import type { RepairAction, RepairOrder } from './actions'
import type { RepairDecision } from './types'
import type { WorkflowRun } from '../store'
import type { Reminder } from '@/lib/agent/reminders'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const TEAM = new ObjectId()
const team = TEAM.toHexString()
const OWNER = new ObjectId()
const owner = OWNER.toHexString()
const MATE = new ObjectId()
const mate = MATE.toHexString()
const projectId = '44444444-4444-4444-8444-444444444444'
const sessionId = `wf-repair-${team}`
const actor = { userId: owner, teamId: team }

const repairStage = {
  key: 'resume',
  title: 'Turn it back on',
  kind: 'repair_action',
  timeoutMinutes: 5,
  action: 'automation_resume',
}

const notice = { key: 'tell', title: 'Tell', kind: 'notify', timeoutMinutes: 5, message: 'Done' }

/** A stand-in target: `mode` says how its next change goes. */
function standIn() {
  const target = {
    on: false,
    version: 3,
    attempt: undefined as string | undefined,
    mode: 'works' as 'works' | 'refused' | 'lost_before' | 'lost_after',
    proof: 'pending' as 'pending' | 'passed' | 'failed' | 'stopped',
    gone: false,
    changes: [] as string[],
  }
  const change = (to: boolean, { version, attempt }: RepairOrder) => {
    target.changes.push(to ? 'on' : 'off')
    if (target.mode === 'refused') throw new AppError(429, 'quota', 'No room')
    if (target.mode === 'lost_before') throw new Error('connection lost')
    if (target.version !== version) throw new AppError(409, 'trigger_changed', 'Changed')
    target.on = to
    target.version += 1
    target.attempt = attempt
    if (target.mode === 'lost_after') throw new Error('connection lost')
  }
  const action: RepairAction = {
    preview: async () =>
      target.on
        ? { unavailable: 'already_on' }
        : {
            version: target.version,
            name: 'Morning report',
            failures: 5,
            stoppedAt: null,
            lastGoodRunAt: null,
            reason: 'It failed',
          },
    read: async () =>
      target.gone
        ? null
        : {
            at: target.on ? 'after' : 'before',
            version: target.version,
            attempt: target.attempt,
          },
    execute: async (_target, order) => change(true, order),
    proof: async () => ({ result: target.proof }),
    undo: async (_target, order) => change(false, order),
  }

  return { target, action }
}

const failure = (id: string) =>
  recordTriggerFailure(id, {
    triggers: agentTriggers(),
    pause: async (trigger: AgentTrigger, reason: string, now: Date) => {
      const { pauseTrigger } = await import('@/lib/agent/trigger-executor-authorization')

      return pauseTrigger(trigger, reason, now, agentTriggers(), 'failed_runs')
    },
    notify: () => {},
    language: async () => 'en-US',
    now: () => new Date(),
  } as never)

async function automation(over: Record<string, unknown> = {}): Promise<string> {
  const _id = new ObjectId()
  const now = new Date()

  await agentTriggers().insertOne({
    _id,
    userId: owner,
    teamId: team,
    name: 'Morning report',
    triggerType: 'webhook',
    targetSessionId: sessionId,
    messageTemplate: 'Summarize {{payload}}',
    enabled: true,
    lifecycle: 'armed',
    configRevision: 1,
    createdAt: now,
    updatedAt: now,
    ...over,
  } as never)

  return _id.toHexString()
}

const stoppedAutomation = () =>
  automation({ enabled: false, consecutiveFailures: 5, autoPausedAt: new Date() })
const row = (id: string) => agentTriggers().findOne({ _id: new ObjectId(id) })

const later = (ms: number) => new Date(Date.now() + ms)
const read = async (run: WorkflowRun) => (await workflowRuns().findOne({ _id: run._id }))!
const phase = (run: WorkflowRun, at = -1) => run.repair?.steps.at(at)?.phase

async function begin(automationId: string, stages: unknown[] = [repairStage], startedBy = owner) {
  const definition = await createWorkflow(team, projectId, owner, {
    name: 'Stopped automation',
    sessionId,
    stages,
  })
  const run = await startRun({
    teamId: team,
    projectId,
    workflowId: definition._id.toHexString(),
    startedBy,
    automationId,
  })

  await sweepWorkflows()

  return read(run)
}

const answer = async (
  run: WorkflowRun,
  decision: RepairDecision,
  version?: number,
  userId = owner,
) => {
  const current = await read(run)
  const shown = current.repair?.steps.at(-1)?.preview?.version

  return decide(team, run._id.toHexString(), userId, decision, true, new Date(), {
    version: version ?? shown,
  })
}

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : String(error)),
  )

const clear = async () => {
  await workflows().deleteMany({ teamId: team })
  await workflowRuns().deleteMany({ teamId: team })
  await agentTriggers().deleteMany({ teamId: team })
  await triggerHistory().deleteMany({ teamId: team })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('workflow repairs', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWorkflowIndexes()
    await setupReminderIndexes()
    const now = new Date()

    await teams().insertOne({
      _id: TEAM,
      name: 'Repairs',
      ownerID: OWNER,
      createdAt: now,
      members: [
        { userId: OWNER, role: 'ADMINISTRATOR', joinedAt: now },
        { userId: MATE, role: 'ADMINISTRATOR', joinedAt: now },
      ],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      teamId: team,
      userId: owner,
      mexericaProjectId: projectId,
      title: 'Ops',
      generalAccess: 'none',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    } as never)
    await projects().insertOne({
      _id: projectId,
      teamId: team,
      name: 'Repairs',
      folder: 'repairs',
      repos: [],
      instructions: '',
      visibility: 'team',
      memberIds: [],
      createdBy: owner,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    } as never)
  })
  beforeEach(async () => {
    await clear()
    resetRepairActions()
    setStageRunners({ ...defaultStageRunners, notify: async () => ({ outcome: 'advance' }) })
  })
  afterAll(async () => {
    await clear()
    await agentConversations().deleteOne({ sessionId })
    await projects().deleteOne({ _id: projectId } as never)
    await teams().deleteOne({ _id: TEAM })
    resetRepairActions()
    resetStageRunners()
    await closeDb()
  })

  describe('with a stand-in target', () => {
    const fake = async (stages?: unknown[]) => {
      const { target, action } = standIn()

      setRepairActions({ automation_resume: action })

      return { target, action, run: await begin(await stoppedAutomation(), stages) }
    }

    test('nothing changes before the approval, and proof is what completes the run', async () => {
      const { target, run } = await fake()

      expect(run.status).toBe('waiting_approval')
      expect(run.repair?.steps[0]).toMatchObject({ phase: 'awaiting', preview: { version: 3 } })
      expect(target.changes).toEqual([])
      const approved = await answer(run, 'approve')

      expect(approved.status).toBe('running')
      expect(phase(approved)).toBe('watching')
      await sweepWorkflows(later(1000))
      expect((await read(run)).status).toBe('running')
      target.proof = 'passed'
      await sweepWorkflows(later(2000))
      const done = await read(run)

      expect(done.status).toBe('completed')
      expect(phase(done)).toBe('confirmed')
      expect(target.changes).toEqual(['on'])
    })

    test('a refusal ends the run and starts no later stage', async () => {
      const { target, run } = await fake([repairStage, { ...repairStage, key: 'again' }])
      const refused = await answer(run, 'reject')

      await sweepWorkflows(later(1000))
      expect(refused).toMatchObject({ status: 'failed', reason: 'rejected', stageIndex: 0 })
      expect((await read(run)).repair?.steps).toHaveLength(1)
      expect(target.changes).toEqual([])
    })

    test('two approvals at once make one change', async () => {
      const { target, run } = await fake()
      const codes = await Promise.all([
        codeOf(answer(run, 'approve')),
        codeOf(answer(run, 'approve')),
      ])

      expect(codes.filter((code) => code === 'ok')).toHaveLength(1)
      expect(target.changes).toEqual(['on'])
    })

    test('an approval of another version changes nothing', async () => {
      const { target, run } = await fake()

      expect(await codeOf(answer(run, 'approve', 2))).toBe('repair_changed')
      expect(target.changes).toEqual([])
    })

    test('a target edited after the preview is shown again, not changed', async () => {
      const { target, run } = await fake()

      target.version = 4
      const asked = await answer(run, 'approve', 3)

      expect(asked.status).toBe('waiting_approval')
      expect(asked.repair?.steps[0]).toMatchObject({ phase: 'awaiting', preview: { version: 4 } })
      expect(target.on).toBe(false)
      target.version = 5
      await sweepWorkflows(later(1000))
      expect((await read(run)).repair?.steps[0]?.preview?.version).toBe(5)
    })

    test('a target that came back on its own ends the offer', async () => {
      const { target, run } = await fake()

      target.on = true
      await sweepWorkflows(later(1000))
      expect(await read(run)).toMatchObject({ status: 'cancelled', reason: 'repair_unavailable' })
    })

    test('a refused change fails with its reason', async () => {
      const { target, run } = await fake()

      target.mode = 'refused'
      const failed = await answer(run, 'approve')

      expect(failed).toMatchObject({ status: 'failed', reason: 'repair_failed' })
      expect(failed.repair?.steps[0]).toMatchObject({ phase: 'failed', reason: 'quota' })
    })

    test('a change that applied before the answer was lost is found, not repeated', async () => {
      const { target, run } = await fake()

      target.mode = 'lost_after'
      expect(phase(await answer(run, 'approve'))).toBe('watching')
      expect(target.changes).toEqual(['on'])
    })

    test('an uncertain change is read again and never repeated by itself', async () => {
      const { target, run } = await fake()

      target.mode = 'lost_before'
      const uncertain = await answer(run, 'approve')

      expect(uncertain.status).toBe('running')
      expect(phase(uncertain)).toBe('uncertain')
      expect(await codeOf(cancelRun(team, run._id.toHexString()))).toBe('repair_busy')
      await sweepWorkflows(later(1000))
      expect(phase(await read(run))).toBe('uncertain')
      await sweepWorkflows(later(RETRY_MS + 1000))
      const asked = await read(run)

      expect(asked.status).toBe('waiting_approval')
      expect(phase(asked)).toBe('awaiting')
      expect(target.changes).toEqual(['on'])
    })

    test('a server that died while changing leaves an uncertain result, settled by reading', async () => {
      for (const applied of [false, true]) {
        const { target, run } = await fake()

        await workflowRuns().updateOne(
          { _id: run._id },
          {
            $set: {
              status: 'running',
              'repair.steps.0.phase': 'executing',
              'repair.steps.0.startedAt': new Date(),
              'repair.steps.0.attempt': 'cut',
              'repair.steps.0.approvedBy': owner,
            },
          },
        )
        if (applied) Object.assign(target, { on: true, version: 4, attempt: 'cut' })
        await sweepWorkflows(later(1000))
        expect(phase(await read(run))).toBe('executing')
        await sweepWorkflows(later(LEASE_MS + 1000))
        expect(phase(await read(run))).toBe(applied ? 'watching' : 'uncertain')
        expect(target.changes).toEqual([])
      }
    })

    test('a proven failure offers undo, and undo puts it back once', async () => {
      const { target, run } = await fake()

      await answer(run, 'approve')
      target.proof = 'failed'
      await sweepWorkflows(later(1000))
      const broken = await read(run)

      expect(broken.status).toBe('waiting_approval')
      expect(phase(broken)).toBe('broken')
      const codes = await Promise.all([codeOf(answer(run, 'undo')), codeOf(answer(run, 'undo'))])
      const undone = await read(run)

      expect(codes.filter((code) => code === 'ok')).toHaveLength(1)
      expect(undone).toMatchObject({ status: 'failed', reason: 'repair_undone' })
      expect(phase(undone)).toBe('undone')
      expect(target.changes).toEqual(['on', 'off'])
    })

    test('keeping it on after a failure ends the run without a change', async () => {
      const { target, run } = await fake()

      await answer(run, 'approve')
      target.proof = 'failed'
      await sweepWorkflows(later(1000))
      expect(await answer(run, 'keep')).toMatchObject({ status: 'failed', reason: 'repair_kept' })
      expect(target.changes).toEqual(['on'])
    })

    test('undo never touches what someone else changed', async () => {
      const { target, run } = await fake()

      await answer(run, 'approve')
      target.proof = 'failed'
      await sweepWorkflows(later(1000))
      target.version = 9
      const blocked = await answer(run, 'undo')

      expect(blocked).toMatchObject({ status: 'failed', reason: 'repair_undo_blocked' })
      expect(phase(blocked)).toBe('undo_blocked')
      expect(target.on).toBe(true)
    })

    test('an undo that is refused stops there and says so', async () => {
      const { target, run } = await fake()

      await answer(run, 'approve')
      target.proof = 'failed'
      await sweepWorkflows(later(1000))
      target.mode = 'refused'
      const failed = await answer(run, 'undo')

      expect(failed).toMatchObject({ status: 'failed', reason: 'repair_undo_failed' })
      expect(phase(failed)).toBe('undo_failed')
    })

    test('an undo cut off by a dead server is settled by reading, then asked for again', async () => {
      const { target, run } = await fake()

      await answer(run, 'approve')
      target.proof = 'failed'
      await sweepWorkflows(later(1000))
      const cut = {
        status: 'running' as const,
        'repair.steps.0.phase': 'undoing' as const,
        'repair.steps.0.startedAt': new Date(),
        'repair.steps.0.attempt': 'cut',
      }

      await workflowRuns().updateOne({ _id: run._id }, { $set: cut })
      await sweepWorkflows(later(LEASE_MS + 1000))
      expect(phase(await read(run))).toBe('undoing')
      await sweepWorkflows(later(RETRY_MS + 1000))
      expect(await read(run)).toMatchObject({ status: 'waiting_approval' })
      expect(target.changes).toEqual(['on'])
      await workflowRuns().updateOne({ _id: run._id }, { $set: cut })
      Object.assign(target, { on: false, version: 5, attempt: 'cut' })
      await sweepWorkflows(later(LEASE_MS + 1000))
      expect(phase(await read(run))).toBe('undone')
      expect(target.changes).toEqual(['on'])
    })

    test('what someone else switched while a try was out is never taken as the repair’s', async () => {
      const first = await fake()

      first.target.mode = 'lost_before'
      expect(phase(await answer(first.run, 'approve'))).toBe('uncertain')
      Object.assign(first.target, { on: true, version: 4 })
      await sweepWorkflows(later(1000))
      expect(await read(first.run)).toMatchObject({
        status: 'cancelled',
        reason: 'repair_unavailable',
      })

      const second = await fake()

      await answer(second.run, 'approve')
      second.target.proof = 'failed'
      await sweepWorkflows(later(1000))
      second.target.mode = 'lost_before'
      expect(phase(await answer(second.run, 'undo'))).toBe('undoing')
      Object.assign(second.target, { on: false, version: 6 })
      await sweepWorkflows(later(LEASE_MS + 1000))
      expect(phase(await read(second.run))).toBe('undo_blocked')
    })

    test('two actions are undone in the reverse order', async () => {
      const order: string[] = []
      const [first, second] = [standIn(), standIn()]
      const named = (name: string, action: RepairAction): RepairAction => ({
        ...action,
        undo: async (...args) => {
          order.push(name)
          await action.undo?.(...args)
        },
      })
      const run = await (async () => {
        setRepairActions({
          automation_resume: named('first', first.action),
          second: named('second', second.action),
        })
        const definition = await createWorkflow(team, projectId, owner, {
          name: 'Two',
          sessionId,
          stages: [repairStage, { ...repairStage, key: 'second' }],
        })

        await workflows().updateOne({ _id: definition._id }, {
          $set: { 'stages.1.action': 'second' },
        } as never)
        const started = await startRun({
          teamId: team,
          projectId,
          workflowId: definition._id.toHexString(),
          startedBy: owner,
          automationId: await stoppedAutomation(),
        })

        await sweepWorkflows()

        return started
      })()

      await answer(run, 'approve')
      first.target.proof = 'passed'
      await sweepWorkflows(later(1000))
      expect((await read(run)).status).toBe('queued')
      await sweepWorkflows(later(2000))
      second.target.mode = 'refused'
      const failed = await answer(run, 'approve')

      expect(failed.status).toBe('waiting_approval')
      expect(failed.repair?.steps.map((step) => step.phase)).toEqual(['confirmed', 'failed'])
      await answer(run, 'undo')
      expect(order).toEqual(['first'])
      expect((await read(run)).repair?.steps.map((step) => step.phase)).toEqual([
        'undone',
        'failed',
      ])

      order.length = 0
      Object.assign(first.target, { on: false, version: 3, mode: 'works', proof: 'pending' })
      Object.assign(second.target, { on: false, version: 3, mode: 'works', proof: 'pending' })
      const again = await startRun({
        teamId: team,
        projectId,
        workflowId: run.workflowId.toHexString(),
        startedBy: owner,
        automationId: run.repair!.automationId,
      })

      await sweepWorkflows()
      await answer(again, 'approve')
      first.target.proof = 'passed'
      await sweepWorkflows(later(1000))
      await sweepWorkflows(later(2000))
      await answer(again, 'approve')
      second.target.proof = 'failed'
      await sweepWorkflows(later(3000))
      await answer(again, 'undo')
      expect(order).toEqual(['second', 'first'])
      expect((await read(again)).repair?.steps.map((step) => step.phase)).toEqual([
        'undone',
        'undone',
      ])
    })

    test('waiting for proof holds no running slot and ends unproven after its limit', async () => {
      const { run } = await fake()

      await answer(run, 'approve')
      const second = await startRun({
        teamId: team,
        projectId,
        workflowId: run.workflowId.toHexString(),
        startedBy: owner,
        automationId: run.repair!.automationId,
      })

      await workflows().updateOne({ _id: run.workflowId }, { $set: { maxConcurrentRuns: 1 } })
      await sweepWorkflows(later(1000))
      expect((await read(second)).status).not.toBe('queued')
      await sweepWorkflows(later(PROOF_MS + 1000))
      expect(await read(run)).toMatchObject({ status: 'failed', reason: 'repair_unconfirmed' })
    })

    test('only an unanswered offer can be paused, and resuming shows it afresh', async () => {
      const { target, run } = await fake()
      const id = run._id.toHexString()

      await pauseRun(team, id)
      expect(await codeOf(answer(run, 'approve'))).toBe('illegal_transition')
      target.version = 7
      await resumeRun(team, id)
      await sweepWorkflows(later(1000))
      expect((await read(run)).repair?.steps[0]).toMatchObject({
        phase: 'awaiting',
        preview: { version: 7 },
      })
      await answer(run, 'approve')
      expect(await codeOf(pauseRun(team, id))).toBe('repair_busy')
      expect((await cancelRun(team, id)).status).toBe('cancelled')
      expect(target.changes).toEqual(['on'])
    })

    test('a report from a Bot neither approves nor proves a repair', async () => {
      const { run } = await fake()
      const key = run.pendingEffectKey!
      const id = run._id.toHexString()

      await reportAgentResult(team, id, key, 'advance', 'done', 1)
      expect((await read(run)).status).toBe('waiting_approval')
      await answer(run, 'approve')
      await reportAgentResult(team, id, key, 'advance', 'done', 1)
      expect(phase(await read(run))).toBe('watching')
      expect((await read(run)).status).toBe('running')
    })

    test('switched off, nothing new is approved but undo still works', async () => {
      const { target, run } = await fake()
      const before = config.mexericaWorkflowRepairs

      try {
        Object.assign(config, { mexericaWorkflowRepairs: false })
        expect(await codeOf(answer(run, 'approve'))).toBe('repair_off')
        Object.assign(config, { mexericaWorkflowRepairs: true })
        await answer(run, 'approve')
        target.proof = 'failed'
        await sweepWorkflows(later(1000))
        Object.assign(config, { mexericaWorkflowRepairs: false })
        expect(await codeOf(begin(await stoppedAutomation()))).toBe('repair_off')
        expect(phase(await answer(run, 'undo'))).toBe('undone')
      } finally {
        Object.assign(config, { mexericaWorkflowRepairs: before })
      }
    })

    test('only codes of the closed list resolve', () => {
      expect(() => repairAction('restart_server')).toThrow()
      expect(() => repairAction('constructor')).toThrow()
    })

    test('a stage after the repair runs once it is proven', async () => {
      const { target, run } = await fake([repairStage, notice])

      await answer(run, 'approve')
      await sweepWorkflows(later(1000))
      expect((await read(run)).stageIndex).toBe(0)
      target.proof = 'passed'
      await sweepWorkflows(later(2000))
      await sweepWorkflows(later(3000))
      expect((await read(run)).status).toBe('completed')
    })
  })

  describe('with a real automation', () => {
    const failFiveTimes = async (id: string) => {
      for (let run = 0; run < 5; run += 1) await failure(id)
    }

    test('it fails five times, its owner turns it back on and the next run proves it', async () => {
      const id = await automation()

      await recordGoodRun(id)
      await failFiveTimes(id)
      expect(await row(id)).toMatchObject({ enabled: false, consecutiveFailures: 5 })
      const run = await begin(id)

      expect(run.repair?.steps[0]?.preview).toMatchObject({ failures: 5, name: 'Morning report' })
      expect(run.repair?.steps[0]?.preview?.reason).toContain('Paused after 5 runs')
      expect(run.repair?.steps[0]?.preview?.lastGoodRunAt).toBeInstanceOf(Date)
      expect(run.input).toContain('Failed runs in a row: 5')
      await updateTrigger(id, actor, { messageTemplate: 'Fixed {{payload}}' })
      await sweepWorkflows()
      await answer(run, 'approve')
      const on = await row(id)

      expect(on).toMatchObject({ enabled: true, lifecycle: 'armed' })
      expect(on?.autoPauseReason).toBeUndefined()
      expect((await triggerHistory().find({ triggerId: id }).toArray()).at(-1)).toMatchObject({
        actorId: owner,
        via: 'request',
      })
      await sweepWorkflows(later(1000))
      expect(phase(await read(run))).toBe('watching')
      await recordTriggerRan(id, runDeps())
      await sweepWorkflows(later(1500))
      expect(phase(await read(run))).toBe('watching')
      await recordGoodRun(id)
      await sweepWorkflows(later(2000))
      const done = await read(run)

      expect(done.status).toBe('completed')
      expect(phase(done)).toBe('confirmed')
      expect(done.repair?.steps[0]?.preview?.failures).toBe(5)
    })

    test('a run that began before the repair proves nothing', async () => {
      const id = await automation()

      await failFiveTimes(id)
      const run = await begin(id)

      await answer(run, 'approve')
      const at = (await row(id))!.lastRepair!.at

      await recordGoodRun(id, new Date(at.getTime() - 1))
      await sweepWorkflows(later(1000))
      expect(phase(await read(run))).toBe('watching')
      await recordGoodRun(id, at)
      await recordGoodRun(id, new Date(at.getTime() - 1))
      await sweepWorkflows(later(2000))
      expect(phase(await read(run))).toBe('confirmed')
    })

    test('a try held past its time cannot turn it on after the owner refused', async () => {
      const id = await stoppedAutomation()
      const run = await begin(id)
      const real = repairAction('automation_resume')
      let release = () => {}
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      let late: Promise<unknown> = Promise.resolve()

      setRepairActions({
        automation_resume: {
          ...real,
          execute: (target, order, by) => {
            late = held.then(() =>
              codeOf(real.execute(target, { ...order, before: new Date(Date.now() - 1) }, by)),
            )

            return Promise.reject(new Error('connection lost'))
          },
        },
      })
      expect(phase(await answer(run, 'approve'))).toBe('uncertain')
      await sweepWorkflows(later(RETRY_MS + 1000))
      expect((await answer(run, 'reject')).status).toBe('failed')
      release()
      expect(await late).toBe('trigger_changed')
      expect((await row(id))?.enabled).toBe(false)
    })

    test('the next run fails: its owner undoes and it stops again', async () => {
      const id = await automation()

      await failFiveTimes(id)
      const run = await begin(id)

      await answer(run, 'approve')
      await failure(id)
      await sweepWorkflows(later(1000))
      expect(phase(await read(run))).toBe('broken')
      expect(phase(await answer(run, 'undo'))).toBe('undone')
      const off = await row(id)

      expect(off?.enabled).toBe(false)
      expect(off?.autoPauseReason).toContain('Paused after 5 runs')
      expect(run.repair?.steps[0]?.preview?.stoppedAt).toEqual(off!.autoPausedAt!)
      expect(phase(await begin(id))).toBe('awaiting')
    })

    test('one its owner switched off after a failure is not a stopped automation', async () => {
      const id = await automation()

      await failure(id)
      await updateTrigger(id, actor, { enabled: false })
      expect(await row(id)).toMatchObject({ enabled: false, consecutiveFailures: 1 })
      expect(await codeOf(begin(id))).toBe('automation_not_stopped')

      const resumed = await automation()

      await failFiveTimes(resumed)
      await updateTrigger(resumed, actor, { enabled: true })
      await updateTrigger(resumed, actor, { enabled: false })
      expect(await codeOf(begin(resumed))).toBe('automation_not_stopped')
    })

    test('a pause marked late never lands on one its owner switched off since', async () => {
      const id = await automation({ consecutiveFailures: 4, failingSince: new Date() })

      await recordTriggerFailure(id, {
        triggers: agentTriggers(),
        pause: async (trigger: AgentTrigger, reason: string, now: Date) => {
          const { pauseTrigger } = await import('@/lib/agent/trigger-executor-authorization')
          const paused = await pauseTrigger(trigger, reason, now, agentTriggers(), 'failed_runs')

          await updateTrigger(id, actor, { enabled: true })
          await updateTrigger(id, actor, { enabled: false })

          return paused
        },
        notify: () => {},
        language: async () => 'en-US',
        now: () => new Date(),
      } as never)
      expect((await row(id))?.autoPausedAt).toBeUndefined()
      expect(await codeOf(begin(id))).toBe('automation_not_stopped')
    })

    test('refusing leaves it stopped, with its reason', async () => {
      const id = await automation()

      await failFiveTimes(id)
      await answer(await begin(id), 'reject')
      expect(await row(id)).toMatchObject({ enabled: false, consecutiveFailures: 5 })
    })

    test('nobody but its owner starts or decides it', async () => {
      const id = await stoppedAutomation()

      expect(await codeOf(begin(id, undefined, mate))).toBe('repair_needs_owner')
      const run = await begin(id)
      const runId = run._id.toHexString()
      const version = run.repair?.steps[0]?.preview?.version

      expect(await codeOf(answer(run, 'approve', version, mate))).toBe('repair_needs_owner')
      expect(
        await codeOf(
          decide(team, runId, owner, 'approve', true, new Date(), { version, agentCaller: true }),
        ),
      ).toBe('repair_needs_owner')
      expect((await row(id))?.enabled).toBe(false)
      const mates = { teamId: team, userId: mate }

      expect(await listBergaAttention({ teamId: team, userId: owner }, 'EDITOR')).toContainEqual(
        expect.objectContaining({ kind: 'workflow_repair', runId }),
      )
      expect(await listBergaAttention(mates, 'EDITOR')).toEqual([])
    })

    test('it starts only for the person’s own stopped automation in this project', async () => {
      const refused = async (id: string) => codeOf(begin(id))

      expect(await refused(await automation())).toBe('automation_not_stopped')
      expect(await refused(await automation({ enabled: false, lifecycle: 'draft' }))).toBe(
        'automation_not_stopped',
      )
      expect(await refused(await automation({ enabled: false }))).toBe('automation_not_stopped')
      const stopped = { enabled: false, autoPausedAt: new Date() }

      expect(await refused(await automation({ ...stopped, userId: mate }))).toBe(
        'automation_not_stopped',
      )
      expect(await refused(await automation({ ...stopped, targetSessionId: 'elsewhere' }))).toBe(
        'automation_not_stopped',
      )
    })

    test('its Bot is never told why it stopped where someone else reads', async () => {
      const id = await stoppedAutomation()
      const share = (set: object, unset: object = {}) =>
        agentConversations().updateOne({ sessionId }, { $set: set, $unset: unset } as never)
      const investigate = {
        key: 'look',
        title: 'Look',
        kind: 'agent_step',
        timeoutMinutes: 5,
        instructions: 'Find the cause',
      }

      try {
        await share({ title: 'Ops' }, { generalAccess: '' })
        expect(await codeOf(begin(id))).toBe('repair_conversation_shared')
        await share({ generalAccess: 'view' })
        expect(await codeOf(begin(id))).toBe('repair_conversation_shared')
        await share({ generalAccess: 'none', participantIds: [mate] })
        expect(await codeOf(begin(id))).toBe('repair_conversation_shared')
        await share({ participantIds: [] })
        await larkAgentThreads().insertOne({ sessionId } as never)
        expect(await codeOf(begin(id))).toBe('repair_conversation_shared')
        await larkAgentThreads().deleteMany({ sessionId })
        expect(await workflowRuns().countDocuments({ teamId: team })).toBe(0)

        const run = await begin(id, [investigate, repairStage])

        await share({ generalAccess: 'view' })
        expect(
          await workflowStageRunners().agentStep(run, investigate as never, run.idempotencyKey),
        ).toEqual({ outcome: 'block', reason: 'conversation_shared' })
        await share({ generalAccess: 'none' })
        setStageRunners(workflowStageRunners())
        const looks = [
          (alarm: Reminder) => skipStaleWorkflowAlarm(alarm, new Date()),
          async (alarm: Reminder) =>
            (
              await liveWorkflowSteps([
                buildPendingUserMessage({
                  renderedText: 'Look',
                  source: 'agent.resource',
                  actorUserId: owner,
                  metadata: systemSender(
                    `${SCHEDULED_WORK_SENDER}${alarm._id.toHexString()}`,
                    'Scheduled work',
                  ),
                }),
              ])
            ).length === 0,
        ]

        // Shared after its wake-up was scheduled: neither the delivery nor the queue starts it.
        for (const refuses of looks) {
          const waiting = await begin(id, [investigate, repairStage])
          const alarm = async () => {
            const { pendingEffectKey } = await read(waiting)

            return (await reminders().findOne({
              userId: owner,
              dedupeKey: stageReminderKey(pendingEffectKey!),
            }))!
          }
          const scheduled = await alarm()

          expect(await refuses(scheduled)).toBe(false)
          await share({ generalAccess: 'view' })
          expect(await refuses(scheduled)).toBe(true)
          expect(await read(waiting)).toMatchObject({
            status: 'paused',
            reason: 'conversation_shared',
          })
          await share({ generalAccess: 'none' })
          await resumeRun(team, waiting._id.toHexString(), new Date(), owner)
          await sweepWorkflows()
          expect(await refuses(await alarm())).toBe(false)
        }
        await share({ generalAccess: 'view' })
        // A Bot is its owner's alone, whatever access was stored with it.
        await share({ avatar: 'bot' })
        expect(await codeOf(begin(id))).toBe('ok')
      } finally {
        await larkAgentThreads().deleteMany({ sessionId })
        await reminders().deleteMany({ userId: owner })
        await share({ generalAccess: 'none' }, { avatar: '', participantIds: '' })
      }
    })

    test('once it is on, only its owner drops the repair, while they can still decide it', async () => {
      const cancel = (run: WorkflowRun, by: string) =>
        codeOf(cancelRun(team, run._id.toHexString(), new Date(), by))
      const unanswered = await begin(await stoppedAutomation())

      expect(await cancel(unanswered, mate)).toBe('ok')
      const first = await begin(await stoppedAutomation())

      await answer(first, 'approve')
      expect(await cancel(first, mate)).toBe('repair_needs_owner')
      expect((await read(first)).status).toBe('running')
      expect(await cancel(first, owner)).toBe('ok')
      const change = (update: object) =>
        teams().updateOne({ _id: TEAM, 'members.userId': OWNER }, update as never)

      for (const [away, back] of [
        [{ $set: { 'members.$.role': 'VIEWER' } }, { $set: { 'members.$.role': 'ADMINISTRATOR' } }],
        [
          { $set: { 'members.$.deletedAt': new Date() } },
          { $unset: { 'members.$.deletedAt': '' } },
        ],
      ] as const) {
        const run = await begin(await stoppedAutomation())

        await answer(run, 'approve')
        await change(away)
        try {
          expect(await cancel(run, mate)).toBe('ok')
        } finally {
          await change(back)
        }
      }
    })

    test('a deleted automation ends the repair', async () => {
      const id = await stoppedAutomation()
      const run = await begin(id)

      await agentTriggers().deleteOne({ _id: new ObjectId(id) })
      await sweepWorkflows(later(1000))
      expect(await read(run)).toMatchObject({ status: 'cancelled', reason: 'repair_unavailable' })
    })
  })
})
