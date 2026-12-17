import { botDispatchDeliveries } from './idempotency'
import { buildSessionDeliveryKey } from './session-delivery'

import type { BotDispatchProvider } from './idempotency'
import type { SessionDeliverySource } from './session-delivery'

export type ReconcileSessionDeliveryOutcome = 'reconciled' | 'already_admitted' | 'conflict'

async function reconcileSessionDeliveryInternal(args: {
  provider: BotDispatchProvider
  deliveryId: string
  sessionId: string
  expectedSource: SessionDeliverySource
  expectedJobId: string
  allowPendingTakeover: boolean
}): Promise<ReconcileSessionDeliveryOutcome> {
  const _id = buildSessionDeliveryKey(args.provider, args.deliveryId, args.sessionId)
  const promoted = await botDispatchDeliveries().findOneAndUpdate(
    {
      _id,
      status: 'pending',
      jobId: args.expectedJobId,
      ...(!args.allowPendingTakeover ? { admittedBy: args.expectedSource } : {}),
    },
    {
      $set: { status: 'dispatched', admittedBy: args.expectedSource, updatedAt: new Date() },
      $unset: { leaseExpiresAt: '', leaseToken: '' },
    },
    { returnDocument: 'after' },
  )

  if (promoted) return 'reconciled'
  const existing = await botDispatchDeliveries().findOne(
    { _id },
    { projection: { status: 1, admittedBy: 1 } },
  )

  return existing &&
    (existing.status === 'dispatched' || existing.status === 'confirmed') &&
    existing.admittedBy === args.expectedSource
    ? 'already_admitted'
    : 'conflict'
}

export async function reconcilePendingSessionDelivery(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  expectedSource: SessionDeliverySource,
  expectedJobId: string,
): Promise<ReconcileSessionDeliveryOutcome> {
  return await reconcileSessionDeliveryInternal({
    provider,
    deliveryId,
    sessionId,
    expectedSource,
    expectedJobId,
    allowPendingTakeover: false,
  })
}

export async function reconcileWorkerSessionDelivery(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
  expectedSource: SessionDeliverySource,
  expectedJobId: string,
): Promise<ReconcileSessionDeliveryOutcome> {
  return await reconcileSessionDeliveryInternal({
    provider,
    deliveryId,
    sessionId,
    expectedSource,
    expectedJobId,
    allowPendingTakeover: true,
  })
}
