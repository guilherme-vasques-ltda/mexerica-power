import { randomUUID } from 'node:crypto'

import { botDispatchDeliveries, buildDeliveryKey } from './idempotency'

import type { BotDispatchDeliveryKey } from './idempotency'

const CONFIRMATION_LEASE_MS = 2 * 60_000

export type ClaimConfirmationOutcome =
  { kind: 'claimed'; leaseToken: string; needsReconcile: boolean } | { kind: 'skip' }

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
    ? { kind: 'claimed', leaseToken, needsReconcile: Boolean(before.confirmationAttempted) }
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
