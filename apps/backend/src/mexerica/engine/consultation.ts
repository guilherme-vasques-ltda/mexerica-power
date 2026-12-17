import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { findSecrets } from '@/lib/secrets/scan'

export type Owner = { userId: string; teamId: string }
export type Turn = Owner & {
  sessionId: string
  turnId: string
  requestId: string
  runtimeId: string
  generation: number
  deadline: number
  connectionRevision: string
}

export type Limit = { units: number; tokens: number }
export type Receipt = Limit & { operation: string }
type Item = {
  status: 'running' | 'completed' | 'stopped' | 'failed'
  startedAt: string
  finishedAt?: string
  result?: string
}
export type RequestState = {
  binding: string
  remaining: Limit
  parent: Limit
  consultation?: Limit
  parentReceipt?: Receipt
  receipt?: Receipt
  item?: Item
  revoked?: true
  closedTurn?: string
  disputed?: true
  readExternal?: true
  consumed?: true
}

export const unavailable = () =>
  new AppError(409, 'consultation_unavailable', 'This request is unavailable.')

export function binding(turn: Turn) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        turn.userId,
        turn.teamId,
        turn.sessionId,
        turn.turnId,
        turn.requestId,
        turn.runtimeId,
        turn.generation,
        turn.deadline,
        turn.connectionRevision,
      ]),
    )
    .digest('hex')
}

export function validLimit(value: Limit, minimum = 1) {
  return [value.units, value.tokens].every((n) => Number.isSafeInteger(n) && n >= minimum)
}

export function subtract(available: Limit, hold: Limit) {
  const remaining = { units: available.units - hold.units, tokens: available.tokens - hold.tokens }

  if (!validLimit(available, 0) || !validLimit(hold) || !validLimit(remaining, 0))
    throw unavailable()

  return remaining
}

export function project(turn: Turn, state: RequestState) {
  const item = state.item

  if (!item || !state.consultation || state.binding !== binding(turn)) throw unavailable()

  return {
    sessionId: turn.sessionId,
    turnId: turn.turnId,
    status: item.status,
    startedAt: item.startedAt,
    ...(item.finishedAt && { finishedAt: item.finishedAt }),
    reserved: state.receipt ? 0 : state.consultation.units,
    confirmed: state.receipt?.units ?? 0,
    ...(item.status === 'completed' && state.readExternal && { result: item.result }),
  }
}

export async function cleanText(value: unknown, bytes: number): Promise<string> {
  if (
    typeof value !== 'string' ||
    !value ||
    value.trim() !== value ||
    Buffer.byteLength(value) > bytes ||
    /[\u202a-\u202e\u2066-\u2069]/u.test(value) ||
    (await findSecrets(value)).length
  )
    throw unavailable()

  return value
}
