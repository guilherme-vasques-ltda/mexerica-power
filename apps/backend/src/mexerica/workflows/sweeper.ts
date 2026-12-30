// Workflows (MEP-1389): follows queued and running runs. A plain interval without Redis; every
// claimed effect is conditional on the run's version and pendingEffectKey.
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { runConfirmationWait } from './confirmation/advance'
import { deliverConfirmationDeadlines } from './confirmation/deadline'
import { applyStageOutcome, endForTokenCap, enterApproval, remainingTokens } from './machine'
import { MAX_RUNNING_PER_TEAM } from './policy'
import { runStage, setStageRunners } from './ports'
import { cancelRunsOfGoneProjects } from './project-gone'
import { followRepairs } from './repair/flow'
import { HOLDS_SLOT } from './queue-capacity'
import { workflowStageRunners } from './runners'
import { reportAgentResult } from './service'
import { workflowRuns, workflows } from './store'
import { applyTransition } from './transition-write'

import type { WorkflowDefinition } from './policy'

export const WORKFLOW_SWEEP_MS = 30_000
const BATCH = 200

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false

async function promoteQueued(now: Date): Promise<number> {
  const queued = await workflowRuns()
    .find({ status: 'queued' })
    .sort({ queuedAt: 1, createdAt: 1, _id: 1 })
    .limit(BATCH)
    .toArray()
  const definitions = new Map<string, WorkflowDefinition | null>()
  let promoted = 0

  for (const run of queued) {
    const workflowKey = run.workflowId.toHexString()

    if (!definitions.has(workflowKey))
      definitions.set(workflowKey, await workflows().findOne({ _id: run.workflowId }))
    const definition = definitions.get(workflowKey)

    if (!definition || definition.teamId !== run.teamId || definition.projectId !== run.projectId)
      continue
    const [teamRunning, workflowRunning] = await Promise.all([
      workflowRuns().countDocuments({ teamId: run.teamId, ...HOLDS_SLOT }),
      workflowRuns().countDocuments({ workflowId: run.workflowId, ...HOLDS_SLOT }),
    ])

    if (teamRunning >= MAX_RUNNING_PER_TEAM) continue
    if (workflowRunning >= definition.maxConcurrentRuns) continue
    const stage = run.definitionSnapshot.stages[run.stageIndex]

    if (!stage) continue
    const claimed = await workflowRuns().findOneAndUpdate(
      { _id: run._id, status: 'queued', version: run.version },
      {
        $set: {
          status: 'running',
          stageStartedAt: now,
          stageDeadlineAt: new Date(now.getTime() + stage.timeoutMinutes * 60_000),
          updatedAt: now,
        },
        $inc: { version: 1 },
      },
      { returnDocument: 'after' },
    )

    if (!claimed) continue
    const order = { queuedAt: 1, createdAt: 1, _id: 1 } as const
    const [teamQueue, workflowQueue] = await Promise.all([
      workflowRuns()
        .find({ teamId: run.teamId, ...HOLDS_SLOT }, { projection: { _id: 1 } })
        .sort(order)
        .toArray(),
      workflowRuns()
        .find({ workflowId: run.workflowId, ...HOLDS_SLOT }, { projection: { _id: 1 } })
        .sort(order)
        .toArray(),
    ])
    const teamRank = teamQueue.findIndex((row) => row._id.equals(run._id))
    const workflowRank = workflowQueue.findIndex((row) => row._id.equals(run._id))

    if (
      teamRank === -1 ||
      workflowRank === -1 ||
      teamRank >= MAX_RUNNING_PER_TEAM ||
      workflowRank >= definition.maxConcurrentRuns
    ) {
      await workflowRuns().findOneAndUpdate(
        { _id: run._id, status: 'running', version: claimed.version },
        { $set: { status: 'queued', updatedAt: now }, $inc: { version: 1 } },
      )
      continue
    }
    promoted += 1
  }

  return promoted
}

async function executeRunning(now: Date): Promise<number> {
  const running = await workflowRuns()
    .find({
      status: 'running',
      pendingEffectKey: { $exists: false },
      $or: [{ notBefore: { $exists: false } }, { notBefore: { $lte: now } }],
    })
    .sort({ stageStartedAt: 1, queuedAt: 1 })
    .limit(BATCH)
    .toArray()
  let executed = 0

  for (const run of running) {
    const stage = run.definitionSnapshot.stages[run.stageIndex]

    if (!stage) continue
    try {
      if (stage.kind === 'agent_step' && remainingTokens(run, run.definitionSnapshot) <= 0) {
        const result = endForTokenCap(run, now, { stageKey: stage.key })

        if (result.ok && (await applyTransition(run, result.state, now))) executed += 1
        continue
      }
      if (stage.kind === 'confirmation_wait') {
        if (await runConfirmationWait(run, stage, now)) executed += 1
        continue
      }
      if (run.stageDeadlineAt && run.stageDeadlineAt.getTime() <= now.getTime()) continue
      if (stage.kind === 'human_approval') {
        const result = enterApproval(run, run.definitionSnapshot, now)

        if (result.ok && (await applyTransition(run, result.state, now))) executed += 1
        continue
      }
      const effectKey = run.idempotencyKey

      if (run.completedEffects.includes(effectKey)) continue
      const claimed = await workflowRuns().findOneAndUpdate(
        {
          _id: run._id,
          version: run.version,
          status: 'running',
          pendingEffectKey: { $exists: false },
        },
        { $set: { pendingEffectKey: effectKey, updatedAt: now }, $inc: { version: 1 } },
        { returnDocument: 'after' },
      )

      if (!claimed) continue
      executed += 1
      const result = await runStage(claimed, stage, effectKey)

      if ('started' in result) continue
      await reportAgentResult(
        claimed.teamId,
        claimed._id.toHexString(),
        effectKey,
        result.outcome,
        result.output,
        result.tokens,
        result.reason,
        now,
      )
    } catch (error) {
      logError('mexerica.workflow.execute_failed', error, {
        run_id: run._id.toHexString(),
      })
    }
  }

  return executed
}

async function timeoutStages(now: Date): Promise<number> {
  const due = await workflowRuns()
    .find({ status: 'running', stageDeadlineAt: { $lte: now } })
    .limit(BATCH)
    .toArray()
  let moved = 0

  for (const run of due) {
    try {
      const stage = run.definitionSnapshot.stages[run.stageIndex]

      if (stage?.kind === 'confirmation_wait') {
        if (await runConfirmationWait(run, stage, now)) moved += 1
        continue
      }
      const result = applyStageOutcome(run, run.definitionSnapshot, 'retry', now, 'timeout')

      if (!result.ok) continue
      if (await applyTransition(run, result.state, now)) moved += 1
    } catch (error) {
      logError('mexerica.workflow.timeout_failed', error, { run_id: run._id.toHexString() })
    }
  }

  return moved
}

export async function sweepWorkflows(now = new Date()): Promise<void> {
  await cancelRunsOfGoneProjects(now)
  await promoteQueued(now)
  await executeRunning(now)
  await timeoutStages(now)
  await deliverConfirmationDeadlines(now)
  await followRepairs(now)
}

/** Starts the sweep unless Workflows are switched off: then every run waits where it is. */
export function startWorkflowSweeper(enabled = config.mexericaWorkflows): void {
  if (timer || !enabled) return
  setStageRunners(workflowStageRunners())
  const sweep = () => {
    if (sweeping) return
    sweeping = true
    sweepWorkflows()
      .catch((error: unknown) => {
        logError('mexerica.workflow.sweep_failed', error)
      })
      .finally(() => {
        sweeping = false
      })
  }

  timer = setInterval(sweep, WORKFLOW_SWEEP_MS)
  timer.unref()
}

export function stopWorkflowSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
