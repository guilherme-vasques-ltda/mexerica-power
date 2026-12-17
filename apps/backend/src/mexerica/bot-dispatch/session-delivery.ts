import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { botDispatchDeliveries } from './idempotency'
import {
  defaultInspectQueuedJob,
  probeQueuedJob,
  promotePendingFromQueuedJob,
} from './session-delivery-lookup'

import type { BotDispatchProvider } from './idempotency'
import type { InspectQueuedJobFn } from './session-delivery-lookup'

export { findAdmittedDeliveryForBot } from './session-delivery-lookup'
export type { AdmittedBotDeliveryLookup, InspectQueuedJobFn } from './session-delivery-lookup'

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

type ResolveSessionDeliveryArgs = {
  _id: string
  input: SessionDeliveryClaimInput
  leaseToken: string
  leaseExpiresAt: Date
  now: Date
  inspectExistingJob: InspectQueuedJobFn
}

async function reclaimExpiredPendingDelivery(
  args: ResolveSessionDeliveryArgs,
  existing: { jobId?: string; leaseToken?: string },
): Promise<ClaimSessionDeliveryOutcome> {
  const { _id, input, leaseToken, leaseExpiresAt, now, inspectExistingJob } = args
  const queued = await probeQueuedJob(existing.jobId, input.jobId, inspectExistingJob)

  if (queued) {
    const promoted = await promotePendingFromQueuedJob(
      _id,
      existing.leaseToken,
      queued.source,
      queued.jobId,
      now,
    )

    return promoted
      ? {
          kind: 'already_admitted',
          admittedBy: queued.source,
          sessionId: promoted.sessionId ?? input.sessionId,
        }
      : await inspectExistingSessionDelivery(_id, input.sessionId)
  }

  const reclaimed = await botDispatchDeliveries().findOneAndUpdate(
    {
      _id,
      status: 'pending',
      leaseExpiresAt: { $lte: now },
      ...(existing.leaseToken ? { leaseToken: existing.leaseToken } : {}),
    },
    {
      $set: {
        leaseToken,
        leaseExpiresAt,
        admittedBy: input.source,
        ...(input.jobId ? { jobId: input.jobId } : {}),
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  )

  return reclaimed
    ? { kind: 'claimed', leaseToken }
    : await inspectExistingSessionDelivery(_id, input.sessionId)
}

async function resolveExistingSessionDelivery(
  args: ResolveSessionDeliveryArgs,
): Promise<ClaimSessionDeliveryOutcome> {
  const { _id, input, now } = args
  const existing = await botDispatchDeliveries().findOne(
    { _id },
    {
      projection: {
        status: 1,
        admittedBy: 1,
        sessionId: 1,
        jobId: 1,
        leaseToken: 1,
        leaseExpiresAt: 1,
      },
    },
  )

  if (existing && (existing.status === 'dispatched' || existing.status === 'confirmed')) {
    return {
      kind: 'already_admitted',
      admittedBy: existing.admittedBy ?? 'bot_dispatch',
      sessionId: existing.sessionId ?? input.sessionId,
    }
  }
  if (existing?.status !== 'pending' || !existing.leaseExpiresAt || existing.leaseExpiresAt > now) {
    return await inspectExistingSessionDelivery(_id, input.sessionId)
  }

  return await reclaimExpiredPendingDelivery(args, existing)
}

/**
 * Shared atomic per-(provider, deliveryId, sessionId) reservation contended by
 * BOTH direct bot-dispatch and the generic resource router BEFORE durable
 * turn admission. Before reclaiming an expired `pending` lease, inspects BullMQ
 * so an existing durable job's real producer is preserved instead of overwritten.
 */
export async function claimSessionDelivery(
  input: SessionDeliveryClaimInput,
  now = new Date(),
  inspectExistingJob: InspectQueuedJobFn = defaultInspectQueuedJob,
): Promise<ClaimSessionDeliveryOutcome> {
  const _id = buildSessionDeliveryKey(input.provider, input.deliveryId, input.sessionId)
  const leaseToken = randomUUID()
  const leaseExpiresAt = new Date(now.getTime() + SESSION_DELIVERY_LEASE_MS)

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
      ...(input.jobId ? { jobId: input.jobId } : {}),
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

  return await resolveExistingSessionDelivery({
    _id,
    input,
    leaseToken,
    leaseExpiresAt,
    now,
    inspectExistingJob,
  })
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

export async function reconcilePendingSessionDelivery(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  expectedSource: SessionDeliverySource,
  expectedJobId: string,
): Promise<'reconciled' | 'already_admitted' | 'conflict'> {
  const _id = buildSessionDeliveryKey(provider, deliveryId, sessionId)
  const promoted = await botDispatchDeliveries().findOneAndUpdate(
    { _id, status: 'pending', admittedBy: expectedSource, jobId: expectedJobId },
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
