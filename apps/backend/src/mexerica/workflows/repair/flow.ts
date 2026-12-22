// Workflows (MEP-1627): offers, applies, proves and takes back a repair action. Nothing changes
// without its owner's approval, and an uncertain result is read again, never repeated.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { workflowRuns } from '../store'
import { applyTransition } from '../transition-write'

import { repairAction } from './actions'
import {
  applied,
  confirmed,
  currentStep,
  end,
  hold,
  lastApplied,
  offered,
  repairOf,
  troubled,
  unavailable,
  undoing,
  undone,
} from './machine'
import { LIVE_PHASES, versionAfter } from './types'

import type { RepairActionStage } from '../policy'
import type { WorkflowRun } from '../store'
import type { RepairMove } from './machine'
import type { RepairDecision, RepairStep, RepairTarget } from './types'

/** Longer than any change takes; past it, whoever was applying one is gone. */
export const LEASE_MS = 2 * 60_000
/** How long a repaired target may go without a run before the repair ends unproven. */
export const PROOF_MS = 30 * 24 * 60 * 60_000

const targetOf = (run: WorkflowRun): RepairTarget => {
  const { automationId, ownerUserId } = repairOf(run)

  return { id: automationId, ownerUserId, teamId: run.teamId }
}

const save = (run: WorkflowRun, move: RepairMove, now: Date) =>
  applyTransition(run, move.state, now, { repair: move.repair })

/** Why the target's own rules said no; undefined when it changed meanwhile or the call just broke. */
const refusal = (error: unknown): string | undefined =>
  error instanceof AppError && error.code !== 'trigger_changed' ? error.code : undefined

function logUncertain(run: WorkflowRun, error: unknown): void {
  if (error instanceof AppError) return
  logError('mexerica.workflow.repair_uncertain', error, { run_id: run._id.toHexString() })
}

/** Shows the owner what the action would change as things stand now, or ends the run. */
async function offer(run: WorkflowRun, step: RepairStep, now: Date): Promise<WorkflowRun | null> {
  const preview = await repairAction(step.action).preview(targetOf(run))

  if ('unavailable' in preview)
    return save(run, unavailable(run, step, preview.unavailable, now), now)
  if (step.phase === 'awaiting' && step.preview?.version === preview.version) return run

  return save(run, offered(run, step, preview, now), now)
}

/** The sweep reached a repair stage: it only looks, and waits for the owner. */
export async function openRepair(
  run: WorkflowRun,
  stage: RepairActionStage,
  now: Date,
): Promise<void> {
  if (!run.repair) throw new AppError(409, 'automation_required', 'Choose the automation to repair')
  await offer(
    run,
    { stageKey: stage.key, action: stage.action, phase: 'unavailable', preview: null },
    now,
  )
}

/** Settles a change that did not answer cleanly from the target's real state, never from the error. */
async function settleChange(
  run: WorkflowRun,
  step: RepairStep,
  now: Date,
  refused?: string,
): Promise<WorkflowRun | null> {
  const version = step.preview?.version ?? 0
  const found = await repairAction(step.action).read(targetOf(run))

  if (!found)
    return save(run, troubled(run, { ...step, phase: 'failed', reason: 'gone' }, now), now)
  if (found.at === 'after' && found.version === versionAfter(version))
    return save(run, applied(run, step, now), now)
  if (refused && found.at === 'before')
    return save(run, troubled(run, { ...step, phase: 'failed', reason: refused }, now), now)
  const untouched = found.at === 'before' && found.version === version
  const waited = now.getTime() - (step.startedAt?.getTime() ?? 0)

  if (!untouched || (step.phase === 'uncertain' && waited >= 2 * LEASE_MS))
    return offer(run, step, now)
  if (step.phase === 'uncertain') return run

  return save(run, hold(run, { ...step, phase: 'uncertain' }, 'running', now), now)
}

async function apply(run: WorkflowRun, step: RepairStep, now: Date): Promise<WorkflowRun | null> {
  const actor = { userId: step.approvedBy ?? '', teamId: run.teamId }

  try {
    await repairAction(step.action).execute(targetOf(run), step.preview?.version ?? 0, actor)
  } catch (error) {
    logUncertain(run, error)

    return settleChange(run, step, now, refusal(error))
  }

  return save(run, applied(run, step, now), now)
}

/** Settles an undo from the target's real state: done, still to be asked for again, or not ours. */
async function settleUndo(
  run: WorkflowRun,
  step: RepairStep,
  now: Date,
  refused?: string,
): Promise<WorkflowRun | null> {
  const found = await repairAction(step.action).read(targetOf(run))

  if (found?.at === 'before') return followUndo(run, step, now)
  if (found && refused) return failUndo(run, step, refused, now)
  if (found && found.version === step.leftVersion) {
    const phase = step.stageKey === currentStep(run)?.stageKey ? 'broken' : 'confirmed'

    return save(run, hold(run, { ...step, phase }, 'waiting_approval', now), now)
  }
  const reason = found ? 'changed' : 'gone'

  return save(
    run,
    end(run, { ...step, phase: 'undo_blocked', reason }, 'failed', 'repair_undo_blocked', now),
    now,
  )
}

async function followUndo(
  run: WorkflowRun,
  step: RepairStep,
  now: Date,
): Promise<WorkflowRun | null> {
  const saved = await save(run, undone(run, step, now), now)
  const next = saved?.repair?.steps.find((row) => row.phase === 'undoing')

  return saved && next ? takeBack(saved, next, now) : saved
}

const failUndo = (run: WorkflowRun, step: RepairStep, reason: string, now: Date) =>
  save(
    run,
    end(run, { ...step, phase: 'undo_failed', reason }, 'failed', 'repair_undo_failed', now),
    now,
  )

async function takeBack(
  run: WorkflowRun,
  step: RepairStep,
  now: Date,
): Promise<WorkflowRun | null> {
  const { undo } = repairAction(step.action)

  if (!undo) return failUndo(run, step, 'not_undoable', now)
  const actor = { userId: repairOf(run).ownerUserId, teamId: run.teamId }

  try {
    await undo(targetOf(run), step.leftVersion ?? 0, actor)
  } catch (error) {
    logUncertain(run, error)

    return settleUndo(run, step, now, refusal(error))
  }

  return followUndo(run, step, now)
}

const conflict = () => new AppError(409, 'conflict', 'The run changed; try again')

const illegal = () => new AppError(409, 'illegal_transition', 'Illegal transition')

/** The owner's answer. One conditional write claims it, so a second click changes nothing. */
export async function decideRepair(
  run: WorkflowRun,
  answer: { userId: string; agentCaller?: true; decision: RepairDecision; version?: number },
  now: Date,
): Promise<WorkflowRun> {
  const { userId, decision } = answer
  const step = currentStep(run)

  if (!step || !run.repair || run.status !== 'waiting_approval') throw illegal()
  if (answer.agentCaller || run.repair.ownerUserId !== userId)
    throw new AppError(
      403,
      'repair_needs_owner',
      'Only the owner of the automation can decide this',
    )
  const claim = async (move: RepairMove) => {
    const saved = await save(run, move, now)

    if (!saved) throw conflict()

    return saved
  }

  if (step.phase !== 'awaiting') {
    const last = lastApplied(run.repair)

    if (decision === 'keep')
      return claim(end(run, step, 'failed', 'repair_kept', now, { decision, by: userId }))
    if (decision !== 'undo' || !last) throw illegal()
    const claimed = await claim(undoing(run, last, now, userId))
    const next = claimed.repair?.steps.find((row) => row.phase === 'undoing') ?? last

    return (await takeBack(claimed, next, now)) ?? claimed
  }
  if (decision === 'reject')
    return claim(
      end(run, { ...step, phase: 'refused' }, 'failed', 'rejected', now, { decision, by: userId }),
    )
  if (decision !== 'approve') throw illegal()
  if (!config.mexericaWorkflowRepairs)
    throw new AppError(409, 'repair_off', 'Repairs are switched off on this server')
  if (answer.version === undefined || answer.version !== step.preview?.version)
    throw new AppError(409, 'repair_changed', 'The automation changed; review it and approve again')
  const approved: RepairStep = {
    ...step,
    phase: 'executing',
    startedAt: now,
    approvedBy: userId,
    approvedAt: now,
  }
  const claimed = await claim(hold(run, approved, 'running', now, { decision, by: userId }))

  return (await apply(claimed, approved, now)) ?? claimed
}

async function prove(run: WorkflowRun, step: RepairStep, now: Date): Promise<WorkflowRun | null> {
  const since = step.startedAt ?? now
  const proof = await repairAction(step.action).proof(targetOf(run), since)
  const at = proof.at ?? now

  if (proof.result === 'passed') return save(run, confirmed(run, step, at, now), now)
  if (proof.result === 'failed')
    return save(run, troubled(run, { ...step, phase: 'broken', proofAt: at }, now), now)
  if (proof.result === 'pending' && now.getTime() - since.getTime() < PROOF_MS) return run

  return save(
    run,
    end(run, { ...step, phase: 'unconfirmed' }, 'failed', 'repair_unconfirmed', now),
    now,
  )
}

/** One look at a repair: follows edits of the target, settles what was cut off, waits for proof. */
export async function followRepair(run: WorkflowRun, now: Date): Promise<WorkflowRun | null> {
  const undo = run.repair?.steps.find((row) => row.phase === 'undoing')
  const step = undo ?? currentStep(run)

  if (!step) return run
  const leased = now.getTime() - (step.startedAt?.getTime() ?? 0) < LEASE_MS

  if (step.phase === 'awaiting') return offer(run, step, now)
  if (step.phase === 'watching') return prove(run, step, now)
  if (step.phase === 'uncertain') return settleChange(run, step, now)
  if (step.phase === 'executing' && !leased) return settleChange(run, step, now)
  if (step.phase === 'undoing' && !leased) return settleUndo(run, step, now)

  return run
}

/** Looks at every repair that waits for its owner, for proof or for a cut-off change. */
export async function followRepairs(now: Date): Promise<void> {
  const open = workflowRuns().find({
    status: { $in: ['running', 'waiting_approval'] },
    'repair.steps.phase': { $in: [...LIVE_PHASES] },
  })

  for await (const run of open) {
    try {
      await followRepair(run, now)
    } catch (error) {
      logError('mexerica.workflow.repair_failed', error, { run_id: run._id.toHexString() })
    }
  }
}
