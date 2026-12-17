import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { botDispatchDeliveries } from './idempotency'

import type { BotDispatchProvider } from './idempotency'

export type SessionDeliverySource = 'bot_dispatch' | 'resource_webhook'

export type SessionDeliveryClaimInput = {
  provider: BotDispatchProvider
  deliveryId: string
  sessionId: string
  resourceKey: string
  botId: string
  teamId: string
  ownerId: string
  source: SessionDeliverySource
  /** Durable BullMQ jobId bound to this reservation so workers can reconcile post-enqueue crashes. */
  jobId?: string
}

export type ClaimSessionDeliveryOutcome =
  | { kind: 'claimed'; leaseToken: string }
  | { kind: 'already_admitted'; admittedBy: SessionDeliverySource; sessionId: string }
  | { kind: 'in_flight'; admittedBy?: SessionDeliverySource; jobId?: string }

// Kept well inside BullMQ's 6-attempt exponential backoff window (~155s) so
// even an un-reconcilable in-flight crash recovers before permanent failure.
export const SESSION_DELIVERY_LEASE_MS = 30_000

export function buildSessionDeliveryKey(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify(['session-delivery', provider, deliveryId, sessionId]))
    .digest('hex')
}

async function inspectExistingSessionDelivery(
  id: string,
  fallbackSessionId: string,
): Promise<Exclude<ClaimSessionDeliveryOutcome, { kind: 'claimed' }>> {
  const existing = await botDispatchDeliveries().findOne(
    { _id: id },
    { projection: { status: 1, admittedBy: 1, sessionId: 1, jobId: 1 } },
  )

  if (existing && (existing.status === 'dispatched' || existing.status === 'confirmed')) {
    return {
      kind: 'already_admitted',
      admittedBy: existing.admittedBy ?? 'bot_dispatch',
      sessionId: existing.sessionId ?? fallbackSessionId,
    }
  }

  return {
    kind: 'in_flight',
    ...(existing?.admittedBy ? { admittedBy: existing.admittedBy } : {}),
    ...(existing?.jobId ? { jobId: existing.jobId } : {}),
  }
}

/**
 * Shared atomic per-(provider, deliveryId, sessionId) reservation contended by
 * BOTH direct bot-dispatch and the generic resource router (including every
 * primary and secondary delivery of a resource-window batch) BEFORE durable
 * turn admission.
 */
export async function claimSessionDelivery(
  input: SessionDeliveryClaimInput,
  now = new Date(),
): Promise<ClaimSessionDeliveryOutcome> {
  const _id = buildSessionDeliveryKey(input.provider, input.deliveryId, input.sessionId)
  const leaseToken = randomUUID()
  const leaseExpiresAt = new Date(now.getTime() + SESSION_DELIVERY_LEASE_MS)
  const jobIdField = input.jobId ? { jobId: input.jobId } : {}

  try {
    await botDispatchDeliveries().insertOne({
      _id,
      provider: input.provider,
      deliveryId: input.deliveryId,
      resourceKey: input.resourceKey,
      botId: input.botId,
      teamId: input.teamId,
      ownerId: input.ownerId,
      sessionId: input.sessionId,
      admittedBy: input.source,
      ...jobIdField,
      status: 'pending',
      leaseToken,
      leaseExpiresAt,
      confirmationState: 'posted',
      createdAt: now,
      updatedAt: now,
    })

    return { kind: 'claimed', leaseToken }
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
  }

  const reclaimed = await botDispatchDeliveries().findOneAndUpdate(
    { _id, status: 'pending', leaseExpiresAt: { $lte: now } },
    {
      $set: {
        leaseToken,
        leaseExpiresAt,
        admittedBy: input.source,
        ...jobIdField,
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  )

  return reclaimed
    ? { kind: 'claimed', leaseToken }
    : await inspectExistingSessionDelivery(_id, input.sessionId)
}

export async function markSessionDeliveryAdmitted(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  leaseToken: string,
  status: 'dispatched' | 'confirmed' = 'dispatched',
): Promise<boolean> {
  const res = await botDispatchDeliveries().updateOne(
    {
      _id: buildSessionDeliveryKey(provider, deliveryId, sessionId),
      status: 'pending',
      leaseToken,
    },
    {
      $set: { status, updatedAt: new Date() },
      $unset: { leaseExpiresAt: '', leaseToken: '' },
    },
  )

  return res.matchedCount > 0
}

/**
 * Reconcile a `pending` reservation left behind when a producer enqueued a
 * durable BullMQ job (`jobId`) but crashed or failed before calling
 * `markSessionDeliveryAdmitted`. Only promotes when `admittedBy` and `jobId`
 * match the durable job actually running on the worker.
 */
export async function reconcilePendingSessionDelivery(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  expectedSource: SessionDeliverySource,
  expectedJobId: string,
): Promise<'reconciled' | 'already_admitted' | 'conflict'> {
  const _id = buildSessionDeliveryKey(provider, deliveryId, sessionId)
  const promoted = await botDispatchDeliveries().findOneAndUpdate(
    {
      _id,
      status: 'pending',
      admittedBy: expectedSource,
      jobId: expectedJobId,
    },
    {
      $set: { status: 'dispatched', updatedAt: new Date() },
      $unset: { leaseExpiresAt: '', leaseToken: '' },
    },
    { returnDocument: 'after' },
  )

  if (promoted) return 'reconciled'

  const existing = await botDispatchDeliveries().findOne(
    { _id },
    { projection: { status: 1, admittedBy: 1 } },
  )

  if (
    existing &&
    (existing.status === 'dispatched' || existing.status === 'confirmed') &&
    existing.admittedBy === expectedSource
  ) {
    return 'already_admitted'
  }

  return 'conflict'
}

export async function markSessionDeliveryConfirmed(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
): Promise<void> {
  await botDispatchDeliveries().updateOne(
    {
      _id: buildSessionDeliveryKey(provider, deliveryId, sessionId),
      status: { $in: ['pending', 'dispatched'] },
    },
    {
      $set: { status: 'confirmed', confirmationState: 'posted', updatedAt: new Date() },
      $unset: { leaseExpiresAt: '', leaseToken: '' },
    },
  )
}

export async function releaseSessionDelivery(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  leaseToken: string,
): Promise<void> {
  await botDispatchDeliveries().deleteOne({
    _id: buildSessionDeliveryKey(provider, deliveryId, sessionId),
    status: 'pending',
    leaseToken,
  })
}
