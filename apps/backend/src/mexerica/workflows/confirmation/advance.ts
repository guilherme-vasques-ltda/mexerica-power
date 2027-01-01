import { config } from '@/config'

import { applyStageOutcome } from '../machine'
import { mayRunIn, stepRoom } from '../step-bot'
import { workflowRuns } from '../store'
import { applyTransition } from '../transition-write'

import {
  CONFIRMATION_REASON,
  CONFIRMATION_REVIEW,
  needsConfirmationReview,
  receiptFitsWait,
} from './model'
import { liveConfirmationSource } from './source'

import type { ConfirmationStage } from '../policy'
import type { WorkflowRun } from '../store'

/** One version write marks the signed notice used and advances, even after a process restart. */
export async function runConfirmationWait(run: WorkflowRun, stage: ConfirmationStage, now: Date) {
  if (!config.mexericaWorkflowConfirmations) return false
  const receipts = run.confirmationReceipts ?? []
  const eligible = receipts.filter((row) => receiptFitsWait(row, run, stage.key))
  const source = receipts.some(
    (row) =>
      row.stageKey === stage.key && (row.status === 'received' || row.status === 'needs_review'),
  )
    ? await liveConfirmationSource(
        stage.triggerId,
        run.teamId,
        run.definitionSnapshot.createdBy,
        now,
      )
    : null
  const match = source
    ? eligible.find((row) => row.sourceRevision === (source.configRevision ?? 0))
    : undefined

  if (match && (await mayRunIn(run.projectId, stepRoom(run)))) {
    const result = applyStageOutcome(run, run.definitionSnapshot, 'advance', now)

    return (
      result.ok &&
      Boolean(
        await applyTransition(run, result.state, now, {
          confirmationReceipts: receipts.map((row) =>
            row === match ? { ...row, status: 'used', usedAt: now } : row,
          ),
        }),
      )
    )
  }
  const expired = !run.stageDeadlineAt || run.stageDeadlineAt <= now
  const review = receipts.some((row) =>
    needsConfirmationReview(
      row,
      run,
      stage.key,
      now,
      source ? (source.configRevision ?? 0) : undefined,
    ),
  )

  if (expired || review) {
    const reason = expired ? CONFIRMATION_REASON : CONFIRMATION_REVIEW
    const result = applyStageOutcome(run, run.definitionSnapshot, 'block', now, reason)

    return (
      result.ok &&
      Boolean(
        await applyTransition(run, result.state, now, {
          ...(expired &&
            run.stageDeadlineAt && {
              confirmationDeadlineNotice: { key: run.idempotencyKey, stageKey: stage.key, at: now },
            }),
        }),
      )
    )
  }
  const slept = await workflowRuns().updateOne(
    { _id: run._id, teamId: run.teamId, version: run.version, status: 'running' },
    { $set: { notBefore: run.stageDeadlineAt }, $inc: { version: 1 } },
  )

  return slept.modifiedCount === 1
}
