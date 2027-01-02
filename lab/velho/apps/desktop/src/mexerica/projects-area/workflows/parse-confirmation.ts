import {
  CONFIRMATION_RECEIPT_STATUSES,
  CONFIRMATION_WAIT_STATUSES,
  isConfirmationReference,
} from './model.ts'

import type { ConfirmationReceipt, ConfirmationWait, WorkflowRun } from './model.ts'

const object = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const index = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const date = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))

function parseWait(value: unknown): ConfirmationWait | undefined {
  const row = object(value)
  const status = CONFIRMATION_WAIT_STATUSES.find((candidate) => candidate === row?.status)

  if (
    !row ||
    typeof row.stageKey !== 'string' ||
    !index(row.attempt) ||
    !index(row.round) ||
    !status
  )
    return undefined

  return {
    stageKey: row.stageKey,
    attempt: row.attempt,
    round: row.round,
    status,
    ...(index(row.version) ? { version: row.version, canSkip: row.canSkip === true } : {}),
  }
}

function parseReceipt(value: unknown): ConfirmationReceipt | undefined {
  const row = object(value)
  const status = CONFIRMATION_RECEIPT_STATUSES.find((candidate) => candidate === row?.status)

  if (
    !row ||
    typeof row.stageKey !== 'string' ||
    !(row.attempt === null || index(row.attempt)) ||
    !(row.round === null || index(row.round)) ||
    !status ||
    !date(row.receivedAt) ||
    !(row.usedAt === null || date(row.usedAt))
  )
    return undefined

  return {
    stageKey: row.stageKey,
    attempt: row.attempt,
    round: row.round,
    status,
    receivedAt: row.receivedAt,
    usedAt: row.usedAt,
  }
}

export function parseConfirmation(
  run: Record<string, unknown>,
): Pick<WorkflowRun, 'confirmationRequest' | 'confirmationWait' | 'confirmationHistory'> {
  const confirmationWait = parseWait(run.confirmationWait)
  const confirmationHistory = Array.isArray(run.confirmationHistory)
    ? run.confirmationHistory.flatMap((value: unknown) => parseReceipt(value) ?? [])
    : []

  return {
    ...(isConfirmationReference(run.confirmationRequest)
      ? { confirmationRequest: run.confirmationRequest }
      : {}),
    ...(confirmationWait ? { confirmationWait } : {}),
    ...(confirmationHistory.length ? { confirmationHistory } : {}),
  }
}
