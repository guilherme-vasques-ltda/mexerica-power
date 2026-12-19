import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import {
  botDispatchDeliveries,
  BotDispatchTransientError,
  buildDeliveryKey,
} from './delivery-store'
import { formatConfirmationComment, formatConfirmationMarker } from './parser'

import type { BotDispatchDeliveryKey } from './delivery-store'

const CONFIRMATION_LEASE_MS = 2 * 60_000
const RECONCILE_SKEW_MS = 5 * 60_000

function ignoreReleaseError(): void {
  return
}

export type ClaimConfirmationOutcome =
  | { kind: 'claimed'; leaseToken: string; needsReconcile: boolean; attemptedAt?: Date }
  | { kind: 'skip' }

export function buildConfirmationTag(input: BotDispatchDeliveryKey): string {
  return buildDeliveryKey(input).slice(0, 16)
}

/**
 * Atomically claim the right to post a single confirmation comment for an
 * already-dispatched delivery. Sets `confirmationAttempted: true` on the first
 * claim; any later reclaim returns `needsReconcile: true` so the caller checks
 * the provider for an already-created comment before posting again.
 */
export async function claimBotDispatchConfirmation(
  input: BotDispatchDeliveryKey,
  now = new Date(),
): Promise<ClaimConfirmationOutcome> {
  const leaseToken = randomUUID()
  const confirmationLeaseExpiresAt = new Date(now.getTime() + CONFIRMATION_LEASE_MS)
  const before = await botDispatchDeliveries().findOneAndUpdate(
    {
      _id: buildDeliveryKey(input),
      status: 'dispatched',
      $or: [
        { confirmationState: 'none' },
        { confirmationState: { $exists: false } },
        { confirmationState: 'claiming', confirmationLeaseExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        confirmationState: 'claiming',
        confirmationLeaseToken: leaseToken,
        confirmationLeaseExpiresAt,
        confirmationAttempted: true,
        updatedAt: now,
      },
    },
    { returnDocument: 'before' },
  )

  return before
    ? {
        kind: 'claimed',
        leaseToken,
        needsReconcile: Boolean(before.confirmationAttempted),
        attemptedAt: before.confirmationAttemptedAt ?? before.createdAt,
      }
    : { kind: 'skip' }
}

export async function markBotDispatchConfirmed(
  input: BotDispatchDeliveryKey,
  leaseToken: string,
  commentId?: string,
): Promise<void> {
  await botDispatchDeliveries().updateOne(
    {
      _id: buildDeliveryKey(input),
      confirmationState: 'claiming',
      confirmationLeaseToken: leaseToken,
    },
    {
      $set: {
        status: 'confirmed',
        confirmationState: 'posted',
        ...(commentId ? { commentId } : {}),
        updatedAt: new Date(),
      },
      $unset: { confirmationLeaseToken: '', confirmationLeaseExpiresAt: '' },
    },
  )
}

export async function releaseBotDispatchConfirmation(
  input: BotDispatchDeliveryKey,
  leaseToken: string,
): Promise<void> {
  await botDispatchDeliveries().updateOne(
    {
      _id: buildDeliveryKey(input),
      status: 'dispatched',
      confirmationState: 'claiming',
      confirmationLeaseToken: leaseToken,
    },
    {
      $set: { confirmationState: 'none', updatedAt: new Date() },
      $unset: { confirmationLeaseToken: '', confirmationLeaseExpiresAt: '' },
    },
  )
}

export async function runConfirmationOnce(args: {
  deliveryKey: BotDispatchDeliveryKey
  botTitle: string
  sessionId: string
  claimConfirmation: (key: BotDispatchDeliveryKey) => Promise<ClaimConfirmationOutcome>
  markConfirmed: (
    key: BotDispatchDeliveryKey,
    leaseToken: string,
    commentId?: string,
  ) => Promise<void>
  releaseConfirmation: (key: BotDispatchDeliveryKey, leaseToken: string) => Promise<void>
  findExisting: (marker: string, since?: Date) => Promise<string | undefined>
  postNew: (body: string) => Promise<string | undefined>
  logEventName: string
  logFields: Record<string, unknown>
}): Promise<void> {
  const claim = await args.claimConfirmation(args.deliveryKey)

  if (claim.kind !== 'claimed') return
  const deliveryTag = buildConfirmationTag(args.deliveryKey)
  const marker = formatConfirmationMarker(deliveryTag)

  let commentId: string | undefined

  try {
    const since = claim.attemptedAt
      ? new Date(claim.attemptedAt.getTime() - RECONCILE_SKEW_MS)
      : undefined
    const existingId = claim.needsReconcile ? await args.findExisting(marker, since) : undefined
    const body = formatConfirmationComment(args.botTitle, args.sessionId, deliveryTag)

    commentId = existingId ?? (await args.postNew(body))
  } catch (error) {
    await args.releaseConfirmation(args.deliveryKey, claim.leaseToken).catch(ignoreReleaseError)
    logError(args.logEventName, error, { ...args.logFields, session_id: args.sessionId })
    if (error instanceof BotDispatchTransientError) throw error

    return
  }

  try {
    await args.markConfirmed(args.deliveryKey, claim.leaseToken, commentId)
  } catch (error) {
    await args.releaseConfirmation(args.deliveryKey, claim.leaseToken).catch(ignoreReleaseError)
    logError(args.logEventName, error, { ...args.logFields, session_id: args.sessionId })
    if (error instanceof BotDispatchTransientError) throw error
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'Failed to persist confirmation receipt',
    )
  }
}
