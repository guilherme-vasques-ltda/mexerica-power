import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { OPEN_RUN_STATUSES } from '../policy'
import { mayRunIn, stepRoom } from '../step-bot'
import { workflowRuns } from '../store'

import { CONFIRMATION_HISTORY_LIMIT } from './model'
import { liveConfirmationSource, signedSource } from './source'

import type { ConfirmationNotice, ConfirmationReceipt, ConfirmationReceiptStatus } from './model'
import type { WorkflowRun } from '../store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const CONCURRENT_WRITE_TRIES = 8

function receiptStatus(
  run: WorkflowRun,
  index: number,
  notice: ConfirmationNotice,
  receivedAt: Date,
): ConfirmationReceiptStatus {
  if (notice.request !== run.confirmationRequest) return 'request_mismatch'
  if (Date.parse(notice.expiresAt) <= receivedAt.getTime()) return 'expired'
  if (!OPEN_RUN_STATUSES.includes(run.status) || run.status === 'paused' || index < run.stageIndex)
    return 'closed_attempt'
  const current = index === run.stageIndex

  if (
    (notice.round !== undefined && notice.round !== (run.round ?? 0)) ||
    (notice.attempt !== undefined && notice.attempt !== (current ? run.attempt : 0))
  )
    return 'closed_attempt'
  if (
    current &&
    run.status === 'running' &&
    run.stageDeadlineAt &&
    receivedAt >= run.stageDeadlineAt
  )
    return 'expired'

  return notice.attempt === undefined || notice.round === undefined ? 'needs_review' : 'received'
}

export async function receiveConfirmation(
  authenticated: AgentTrigger,
  notice: ConfirmationNotice,
  receivedAt: Date,
) {
  const teamId = authenticated.teamId

  if (!teamId || !authenticated._id || !signedSource(authenticated)) return 'unavailable'
  const scope = { _id: new ObjectId(notice.runId), teamId }
  const triggerId = authenticated._id.toHexString()

  for (let retry = 0; retry < CONCURRENT_WRITE_TRIES; retry += 1) {
    const run = await workflowRuns().findOne(scope)

    if (!run) return 'unavailable'
    const index = run.definitionSnapshot.stages.findIndex((stage) => stage.key === notice.stageKey)
    const stage = run.definitionSnapshot.stages[index]

    if (
      stage?.kind !== 'confirmation_wait' ||
      !run.confirmationRequest ||
      stage.triggerId !== triggerId ||
      stage.event !== notice.event ||
      run.definitionSnapshot.createdBy !== authenticated.userId
    )
      return 'unavailable'
    const source = await liveConfirmationSource(triggerId, teamId, authenticated.userId, receivedAt)

    if (
      !source ||
      (source.configRevision ?? 0) !== (authenticated.configRevision ?? 0) ||
      !(await mayRunIn(run.projectId, stepRoom(run)))
    )
      return 'unavailable'
    const receipts = run.confirmationReceipts ?? []

    if (receipts.some((row) => row.deliveryId === notice.deliveryId && row.stageKey === stage.key))
      return 'duplicate'
    const status = receiptStatus(run, index, notice, receivedAt)
    const receipt: ConfirmationReceipt = {
      stageKey: stage.key,
      deliveryId: notice.deliveryId,
      attempt: notice.attempt,
      round: notice.round,
      status,
      receivedAt,
      expiresAt: new Date(notice.expiresAt),
      sourceRevision: source.configRevision ?? 0,
      ...(status === 'needs_review'
        ? {
            review: { attempt: index === run.stageIndex ? run.attempt : 0, round: run.round ?? 0 },
          }
        : {}),
    }
    const usedOrWaiting = receipts.filter(
      (row) => row.status === 'used' || row.status === 'received',
    )
    const history = receipts.filter((row) => row.status !== 'used' && row.status !== 'received')

    // A stream of stale notices cannot evict a confirmation that will wake a current or later stage.
    if (
      status === 'received' &&
      usedOrWaiting.some(
        (row) =>
          row.stageKey === stage.key &&
          row.attempt === receipt.attempt &&
          row.round === receipt.round &&
          row.sourceRevision === receipt.sourceRevision &&
          (row.status === 'used' || row.expiresAt >= receipt.expiresAt),
      )
    )
      return 'duplicate'
    if (usedOrWaiting.length >= CONFIRMATION_HISTORY_LIMIT && status === 'received')
      throw new AppError(409, 'confirmation_history_full', 'The confirmation history needs review')

    const next =
      status === 'received'
        ? [...usedOrWaiting, receipt, ...history.slice(-CONFIRMATION_HISTORY_LIMIT)]
        : [...usedOrWaiting, ...[...history, receipt].slice(-CONFIRMATION_HISTORY_LIMIT)]
    const wake =
      (status === 'received' || status === 'needs_review') &&
      index === run.stageIndex &&
      run.status === 'running'
    const stored = await workflowRuns().updateOne(
      { ...scope, version: run.version },
      {
        $set: { confirmationReceipts: next, updatedAt: receivedAt },
        ...(wake ? { $unset: { notBefore: '' } } : {}),
        $inc: { version: 1 },
      },
    )

    if (stored.modifiedCount === 1) return status
  }

  throw new AppError(503, 'confirmation_busy', 'Could not record the confirmation, try again')
}
