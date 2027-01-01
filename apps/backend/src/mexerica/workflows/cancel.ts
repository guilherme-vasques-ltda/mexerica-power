// Workflows (MEP-1582): cancelling a run also takes back the work it left pending. A stage that had
// already started may still finish; what it reports then is kept without reopening the run.
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { projects } from '@/mexerica/projects/store'

import { applyDecision } from './machine'
import { push } from './machine-shared'
import { canDecideOnRun, getWorkflowRun } from './management'
import { recordReceipt, stageOrigin } from './receipts'
import { lastApplied, repairHolds } from './repair/machine'
import { workflowRuns } from './store'
import { saveTransition } from './transition-write'
import { settleNotStarted, withdrawStageReminder } from './withdraw'

import type { CancelledStage, StageOutcome } from './policy'
import type { WorkflowRun } from './store'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'

/** Cancelling drops the offer to undo, so it is its owner's while they can still answer it. */
async function assertMayDropRepair(run: WorkflowRun, by: string | undefined): Promise<void> {
  if (by === undefined || !run.repair || !lastApplied(run.repair)) return
  const { ownerUserId } = run.repair

  if (by === ownerUserId) return
  const [member, project] = await Promise.all([
    getTeamMembership(ownerUserId, run.teamId),
    projects().findOne({ _id: run.projectId, teamId: run.teamId }),
  ])

  if (!member || !project || !canDecideOnRun(project, ownerUserId, member.role)) return
  throw new AppError(403, 'repair_needs_owner', 'Only the owner of the automation can cancel this')
}

export async function cancelRun(
  teamId: string,
  runId: string,
  now = new Date(),
  by?: string,
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)

  if (repairHolds(run, 'cancel'))
    throw new AppError(409, 'repair_busy', 'The repair is being settled; try again in a moment')
  await assertMayDropRepair(run, by)
  const result = applyDecision(run, run.definitionSnapshot, 'cancel', now, by)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)
  const cancelled = await saveTransition(run, result.state, now)
  const met = cancelled.cancelledStage

  if (!met || met.settled) return cancelled
  const withdrawal = await withdrawStageReminder(cancelled, met.effectKey)
  const neverWoken = withdrawal === 'withdrawn' || (withdrawal === 'none' && !run.pendingEffectKey)

  if (!neverWoken) return cancelled

  return (await settleNotStarted(cancelled, met.effectKey, now)) ?? cancelled
}

/** What became of the agent step a cancel met, as the apps read it. */
export function cancelledStageView(
  met: CancelledStage | undefined,
  now: Date,
): 'not_started' | 'may_finish' | 'finished' | 'no_answer' | null {
  if (!met) return null
  if (met.settled) return met.settled

  return met.until > now ? 'may_finish' : 'no_answer'
}

type LateResult = {
  outcome: StageOutcome
  output?: string | null
  tokens?: number
  lastVerdict?: LoopVerdictRecord | null
}

/** What a stage already started reports after the cancel: kept once, the run stays cancelled. */
export async function recordLateResult(
  run: WorkflowRun,
  effectKey: string,
  late: LateResult,
  now: Date,
): Promise<WorkflowRun | null> {
  const origin = stageOrigin(run)
  const receipts = recordReceipt(run, late.output, now, 'late')
  const updated = await workflowRuns().findOneAndUpdate(
    {
      _id: run._id,
      teamId: run.teamId,
      status: 'cancelled',
      'cancelledStage.effectKey': effectKey,
      'cancelledStage.settled': { $exists: false },
    },
    {
      $set: {
        'cancelledStage.settled': 'finished',
        updatedAt: now,
        history: push(run, {
          at: now,
          from: 'cancelled',
          to: 'cancelled',
          stageKey: origin?.stageKey,
          outcome: late.outcome,
        }),
        ...(receipts ? { receipts } : {}),
        ...(late.output === undefined
          ? {}
          : {
              lastOutput: late.output ?? '',
              lastOutputStage: origin?.stageKey,
              lastOutputOrigin: origin,
            }),
        ...(late.lastVerdict && origin
          ? { lastVerdict: late.lastVerdict, lastVerdictOrigin: origin }
          : {}),
      },
      ...(late.lastVerdict === null
        ? { $unset: { lastVerdict: '' as const, lastVerdictOrigin: '' as const } }
        : {}),
      $inc: { version: 1, tokens: late.tokens ?? 0 },
    },
    { returnDocument: 'after' },
  )

  return updated ?? workflowRuns().findOne({ _id: run._id, teamId: run.teamId })
}
