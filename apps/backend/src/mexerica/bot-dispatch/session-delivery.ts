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
}

export type ClaimSessionDeliveryOutcome =
  | { kind: 'claimed'; leaseToken: string }
  | { kind: 'already_admitted'; admittedBy: SessionDeliverySource; sessionId: string }
  | { kind: 'in_flight'; admittedBy?: SessionDeliverySource }

const SESSION_DELIVERY_LEASE_MS = 2 * 60_000

export function buildSessionDeliveryKey(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify(['session-delivery', provider, deliveryId, sessionId]))
    .digest('hex')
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
    { $set: { leaseToken, leaseExpiresAt, admittedBy: input.source, updatedAt: now } },
    { returnDocument: 'after' },
  )

  if (reclaimed) return { kind: 'claimed', leaseToken }

  const existing = await botDispatchDeliveries().findOne(
    { _id },
    { projection: { status: 1, admittedBy: 1, sessionId: 1 } },
  )

  if (existing && (existing.status === 'dispatched' || existing.status === 'confirmed')) {
    return {
      kind: 'already_admitted',
      admittedBy: existing.admittedBy ?? 'bot_dispatch',
      sessionId: existing.sessionId ?? input.sessionId,
    }
  }

  return { kind: 'in_flight', ...(existing?.admittedBy ? { admittedBy: existing.admittedBy } : {}) }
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
