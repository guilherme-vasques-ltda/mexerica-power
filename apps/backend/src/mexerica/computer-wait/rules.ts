// MEP-796: what a held send asks of the requests and queue operations around it.
import { AppError } from '@/lib/errors'

import type { ComputerWaitDelivery } from './dispatch'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export async function computerWaitDeliveryFor(
  supportsComputerWait: boolean | undefined,
  authorize: () => Promise<ComputerWaitDelivery>,
) {
  if (!supportsComputerWait)
    throw new AppError(
      409,
      'computer_wait_unsupported',
      'Update the target computer to send this message',
    )

  return authorize()
}

/** How often a held send looks at its computer again when no reconnect wakes it. */
export const COMPUTER_WAIT_RECHECK_MS = 60_000

/** A held send put back in the queue retries no sooner than this, unless its computer reconnects. */
export function computerWaitRecheckAt(
  wait: NonNullable<PendingUserMessage['computerWait']>,
  now = Date.now(),
): string {
  return new Date(
    Math.min(now + COMPUTER_WAIT_RECHECK_MS, Date.parse(wait.expiresAt)),
  ).toISOString()
}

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

/** Unwraps either the stored `transfer-upload` part or the UI stream's `data-attachment` wrapper. */
export function unwrapUploadPart(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const part = raw as Record<string, unknown>

  if (part.type === 'transfer-upload') return part
  if (
    part.type === 'data-attachment' &&
    part.data &&
    typeof part.data === 'object' &&
    (part.data as { type?: unknown }).type === 'transfer-upload'
  )
    return part.data as Record<string, unknown>

  return null
}

/** True for a plain text part or an uploaded attachment in either wire or stored form. */
export function isEligibleWaitPart(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false
  const part = raw as { type?: unknown; text?: unknown }

  return (part.type === 'text' && typeof part.text === 'string') || unwrapUploadPart(raw) !== null
}

/** Minimal pre-promotion diff stored alongside a promoted send so rollback keeps size under 1 MiB. */
export type PromotionOriginal = {
  offlineSince?: string
  attempts?: number
  awayTries?: number
  retryAfter?: string
  refusedAt?: string
  usageHold?: NonNullable<PendingUserMessage['usageHold']>
  localTools?: boolean
  uploadParts?: [number, unknown][]
}

/** Captures the pre-promotion fields altered when turning an ordinary send into a held wait. */
export function promotionOriginalOf(item: PendingUserMessage): PromotionOriginal {
  const uploadParts: [number, unknown][] = []

  ;(item.chat?.message.parts ?? []).forEach((part, index) => {
    if (unwrapUploadPart(part)) uploadParts.push([index, part])
  })

  return {
    ...(item.offlineSince !== undefined ? { offlineSince: item.offlineSince } : {}),
    ...(item.attempts !== undefined ? { attempts: item.attempts } : {}),
    ...(item.awayTries !== undefined ? { awayTries: item.awayTries } : {}),
    ...(item.retryAfter !== undefined ? { retryAfter: item.retryAfter } : {}),
    ...(item.refusedAt !== undefined ? { refusedAt: item.refusedAt } : {}),
    ...(item.usageHold !== undefined ? { usageHold: item.usageHold } : {}),
    ...(item.chat ? { localTools: item.chat.localTools } : {}),
    ...(uploadParts.length > 0 ? { uploadParts } : {}),
  }
}

/** Rebuilds the exact pre-promotion queued entry from `wait.item` plus its tiny delta (or legacy `originalItem`). */
export function restorePromotedItem(wait: {
  item?: PendingUserMessage
  promotionOriginal?: PromotionOriginal
  originalItem?: PendingUserMessage
}): PendingUserMessage | undefined {
  if (wait.originalItem) return wait.originalItem
  const { item, promotionOriginal: patch } = wait

  if (!item || !patch) return item
  const uploadMap = patch.uploadParts ? new Map(patch.uploadParts) : null
  const parts =
    uploadMap && item.chat
      ? item.chat.message.parts.map((part, index) => uploadMap.get(index) ?? part)
      : item.chat?.message.parts
  const chat = item.chat
    ? {
        ...item.chat,
        localTools: patch.localTools ?? item.chat.localTools,
        ...(parts
          ? { message: { ...item.chat.message, parts: parts as typeof item.chat.message.parts } }
          : {}),
      }
    : undefined

  return {
    ...item,
    ...(patch.offlineSince !== undefined ? { offlineSince: patch.offlineSince } : {}),
    ...(patch.attempts !== undefined ? { attempts: patch.attempts } : {}),
    awayTries: patch.awayTries,
    ...(patch.retryAfter !== undefined ? { retryAfter: patch.retryAfter } : {}),
    ...(patch.refusedAt !== undefined ? { refusedAt: patch.refusedAt } : {}),
    ...(patch.usageHold !== undefined ? { usageHold: patch.usageHold } : {}),
    ...(chat ? { chat } : {}),
  }
}
