// MEP-796: what a held send asks of the requests and queue operations around it.
import { AppError } from '@/lib/errors'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** A held send keeps its place: no reorder or steer moves it, or moves another past it. */
export const computerWaitPinned = () =>
  new AppError(
    409,
    'computer_wait_not_eligible',
    'A message waiting for its computer keeps its place in the queue',
  )

/**
 * Whether changing the queue at these positions moves a held send or carries another past
 * one: a held send lies within the span of positions that change.
 */
export function crossesComputerWait(
  queue: readonly (PendingUserMessage | null | undefined)[],
  changed: readonly number[],
): boolean {
  if (changed.length === 0) return false
  const low = Math.min(...changed)
  const high = Math.max(...changed)

  return queue.some((message, index) => index >= low && index <= high && message?.computerWait)
}

const INTENT_ID = /^[\w-]{1,128}$/

/** The opt-in a send carries, or undefined; a malformed one is refused rather than ignored. */
export function requestedComputerWait(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  const intentId = (value as { intentId?: unknown }).intentId

  if (typeof intentId !== 'string' || !INTENT_ID.test(intentId))
    throw new AppError(400, 'invalid_request', 'A computer wait needs a valid intentId')

  return intentId
}
