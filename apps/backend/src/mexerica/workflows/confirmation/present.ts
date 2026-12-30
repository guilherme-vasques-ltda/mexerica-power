import {
  CONFIRMATION_REASON,
  CONFIRMATION_REVIEW,
  needsConfirmationReview,
  receiptFitsWait,
} from './model'

import type { ConfirmationReceiptStatus } from './model'
import type { RunViewer } from '../recovery'
import type { WorkflowRun } from '../store'

type ConfirmationView = {
  confirmationRequest?: string
  confirmationHistory?: {
    stageKey: string
    attempt: number | null
    round: number | null
    status: ConfirmationReceiptStatus
    receivedAt: string
    usedAt: string | null
  }[]
  confirmationWait?: {
    stageKey: string
    attempt: number
    round: number
    status: 'waiting' | 'received' | 'expired' | 'paused' | 'needs_review'
    version?: number
    canSkip?: boolean
  }
}

export function presentConfirmation(
  run: WorkflowRun,
  viewer: RunViewer,
  visible: boolean,
  now: Date,
  sourceRevision?: number,
): ConfirmationView {
  if (!visible || !run.confirmationRequest) return {}
  const stage = run.definitionSnapshot.stages[run.stageIndex]
  const receipts = run.confirmationReceipts ?? []
  const history = receipts
    .map(({ stageKey, attempt, round, status, receivedAt, usedAt }) => ({
      stageKey,
      attempt: attempt ?? null,
      round: round ?? null,
      status,
      receivedAt: receivedAt.toISOString(),
      usedAt: usedAt?.toISOString() ?? null,
    }))
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
  const active =
    stage?.kind === 'confirmation_wait' && ['queued', 'running', 'paused'].includes(run.status)
  const hasCurrent =
    stage &&
    receipts.some(
      (row) => row.sourceRevision === sourceRevision && receiptFitsWait(row, run, stage.key),
    )
  const review =
    stage &&
    receipts.some((row) => needsConfirmationReview(row, run, stage.key, now, sourceRevision))
  const status =
    run.reason === CONFIRMATION_REASON
      ? 'expired'
      : run.reason === CONFIRMATION_REVIEW
        ? 'needs_review'
        : run.status === 'paused'
          ? 'paused'
          : hasCurrent
            ? 'received'
            : review
              ? 'needs_review'
              : 'waiting'

  return {
    confirmationRequest: run.confirmationRequest,
    confirmationHistory: history,
    ...(active
      ? {
          confirmationWait: {
            stageKey: stage.key,
            attempt: run.attempt,
            round: run.round ?? 0,
            status,
            ...(viewer.canDecide ? { version: run.version, canSkip: run.status === 'paused' } : {}),
          },
        }
      : {}),
  }
}
