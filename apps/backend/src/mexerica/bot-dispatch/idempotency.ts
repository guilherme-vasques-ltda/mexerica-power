import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { setupBotDispatchSessionIndexes } from './session-reservation'

import type { Collection } from 'mongodb'

export {
  buildConfirmationTag,
  claimBotDispatchConfirmation,
  markBotDispatchConfirmed,
  releaseBotDispatchConfirmation,
  runConfirmationOnce,
} from './confirmation-state'
export type { ClaimConfirmationOutcome } from './confirmation-state'
export {
  buildSessionDeliveryKey,
  claimSessionDelivery,
  defaultInspectQueuedJob,
  findAdmittedDeliveryForBot,
  markSessionDeliveryAdmitted,
  markSessionDeliveryConfirmed,
  reconcileFailedDurableEnqueue,
  reconcilePendingSessionDelivery,
  reconcileWorkerSessionDelivery,
  releaseSessionDelivery,
  SESSION_DELIVERY_LEASE_MS,
} from './session-delivery'
export type {
  AdmittedBotDeliveryLookup,
  ClaimSessionDeliveryOutcome,
  InspectQueuedJobFn,
  ReconcileProducerConflictFn,
  SessionDeliveryClaimInput,
  SessionDeliverySource,
} from './session-delivery'
export {
  botDispatchSessions,
  buildSessionReservationKey,
  replaceArchivedBotResourceSession,
  reserveBotResourceSession,
} from './session-reservation'
export type { BotDispatchSessionDoc } from './session-reservation'

export type BotDispatchProvider = 'github' | 'linear'
export type BotDispatchDeliveryStatus = 'pending' | 'dispatched' | 'confirmed'
export type BotDispatchConfirmationState = 'none' | 'claiming' | 'posted'

export type BotDispatchDeliveryKey = {
  provider: BotDispatchProvider
  deliveryId: string
  resourceKey: string
  botId: string
}

export type BotDispatchDeliveryDoc = BotDispatchDeliveryKey & {
  _id: string
  teamId: string
  ownerId: string
  status: BotDispatchDeliveryStatus
  admittedBy?: 'bot_dispatch' | 'resource_webhook'
  jobId?: string
  leaseToken?: string
  leaseExpiresAt?: Date
  sessionId?: string
  confirmationState?: BotDispatchConfirmationState
  confirmationLeaseToken?: string
  confirmationLeaseExpiresAt?: Date
  confirmationAttempted?: true
  confirmationAttemptedAt?: Date
  commentId?: string
  createdAt: Date
  updatedAt: Date
}

export class BotDispatchTransientError extends Error {
  readonly handledSessionIds?: ReadonlySet<string>
  readonly skipAllResourceWakes?: boolean

  constructor(
    message: string,
    context?: { handledSessionIds?: ReadonlySet<string>; skipAllResourceWakes?: boolean },
  ) {
    super(message)
    this.name = 'BotDispatchTransientError'
    this.handledSessionIds = context?.handledSessionIds
    this.skipAllResourceWakes = context?.skipAllResourceWakes
  }
}

const RETENTION_SECONDS = 30 * 86_400
const LEASE_MS = 2 * 60_000

// Literal collection name so MEP-183 registry.test.ts tracks it.
export const botDispatchDeliveries = (): Collection<BotDispatchDeliveryDoc> =>
  db().collection<BotDispatchDeliveryDoc>('mexerica_bot_dispatch_deliveries')

export async function setupBotDispatchIndexes(): Promise<void> {
  await botDispatchDeliveries().createIndexes([
    {
      key: { createdAt: 1 },
      expireAfterSeconds: RETENTION_SECONDS,
      name: 'bot_dispatch_deliveries_ttl',
    },
    { key: { teamId: 1 }, name: 'bot_dispatch_deliveries_team' },
    { key: { ownerId: 1 }, name: 'bot_dispatch_deliveries_owner' },
    {
      key: { provider: 1, deliveryId: 1, sessionId: 1 },
      name: 'bot_dispatch_deliveries_session',
      partialFilterExpression: { sessionId: { $type: 'string' } },
    },
    {
      key: { provider: 1, deliveryId: 1, resourceKey: 1, botId: 1 },
      name: 'bot_dispatch_deliveries_bot_key',
      partialFilterExpression: { sessionId: { $type: 'string' } },
    },
    {
      key: { provider: 1, commentId: 1 },
      name: 'bot_dispatch_deliveries_comment',
      partialFilterExpression: { commentId: { $type: 'string' } },
    },
  ])
  await setupBotDispatchSessionIndexes()
}

export function buildDeliveryKey(input: BotDispatchDeliveryKey): string {
  return createHash('sha256')
    .update(JSON.stringify([input.provider, input.deliveryId, input.resourceKey, input.botId]))
    .digest('hex')
}

export type ClaimDeliveryOutcome =
  | { kind: 'claimed'; leaseToken: string }
  | { kind: 'already_dispatched'; sessionId: string; commentPosted: boolean }
  | { kind: 'in_flight' }

export type AcceptedDeliveryReceipt = {
  sessionId: string
  commentPosted: boolean
}

export async function findAcceptedDelivery(
  input: BotDispatchDeliveryKey,
): Promise<AcceptedDeliveryReceipt | null> {
  const existing = await botDispatchDeliveries().findOne(
    { _id: buildDeliveryKey(input), status: { $ne: 'pending' } },
    { projection: { status: 1, sessionId: 1, confirmationState: 1 } },
  )

  if (!existing?.sessionId) return null

  return {
    sessionId: existing.sessionId,
    commentPosted: existing.status === 'confirmed' || existing.confirmationState === 'posted',
  }
}

export async function hasAcceptedDeliveryForSession(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
): Promise<boolean> {
  if (!deliveryId) return false
  const found = await botDispatchDeliveries().findOne(
    { provider, deliveryId, sessionId, status: { $in: ['dispatched', 'confirmed'] } },
    { projection: { _id: 1 } },
  )

  return Boolean(found)
}

/** Record an accepted delivery receipt for each event in a resource batch. */
export async function recordBatchDeliveryReceipt(
  input: BotDispatchDeliveryKey & { teamId: string; ownerId: string; sessionId: string },
): Promise<void> {
  const now = new Date()
  const _id = buildDeliveryKey(input)

  await botDispatchDeliveries().updateOne(
    { _id },
    {
      $setOnInsert: {
        _id,
        provider: input.provider,
        deliveryId: input.deliveryId,
        resourceKey: input.resourceKey,
        botId: input.botId,
        teamId: input.teamId,
        ownerId: input.ownerId,
        sessionId: input.sessionId,
        status: 'confirmed',
        confirmationState: 'posted',
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  )
}

export async function claimBotDispatchDelivery(
  input: BotDispatchDeliveryKey & { teamId: string; ownerId: string },
  now = new Date(),
): Promise<ClaimDeliveryOutcome> {
  const key = buildDeliveryKey(input)
  const leaseToken = randomUUID()
  const leaseExpiresAt = new Date(now.getTime() + LEASE_MS)

  try {
    await botDispatchDeliveries().insertOne({
      _id: key,
      ...input,
      status: 'pending',
      leaseToken,
      leaseExpiresAt,
      confirmationState: 'none',
      createdAt: now,
      updatedAt: now,
    })

    return { kind: 'claimed', leaseToken }
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
  }

  const taken = await botDispatchDeliveries().findOneAndUpdate(
    { _id: key, status: 'pending', leaseExpiresAt: { $lte: now } },
    { $set: { leaseToken, leaseExpiresAt, updatedAt: now } },
    { returnDocument: 'after' },
  )

  if (taken) return { kind: 'claimed', leaseToken }
  const existing = await findAcceptedDelivery(input)

  if (existing) return { kind: 'already_dispatched', ...existing }

  return { kind: 'in_flight' }
}

/** Verify and extend our active lease right before starting a durable turn. */
export async function renewBotDispatchLease(
  input: BotDispatchDeliveryKey,
  leaseToken: string,
  now = new Date(),
): Promise<boolean> {
  const res = await botDispatchDeliveries().updateOne(
    { _id: buildDeliveryKey(input), status: 'pending', leaseToken },
    { $set: { leaseExpiresAt: new Date(now.getTime() + LEASE_MS), updatedAt: now } },
  )

  return res.matchedCount > 0
}

export async function releaseBotDispatchDelivery(
  input: BotDispatchDeliveryKey,
  leaseToken: string,
): Promise<void> {
  await botDispatchDeliveries().deleteOne({
    _id: buildDeliveryKey(input),
    status: 'pending',
    leaseToken,
  })
}

export async function markBotDispatchDispatched(
  input: BotDispatchDeliveryKey,
  sessionId: string,
  leaseToken: string,
): Promise<boolean> {
  const res = await botDispatchDeliveries().updateOne(
    { _id: buildDeliveryKey(input), status: 'pending', leaseToken },
    {
      $set: {
        status: 'dispatched',
        sessionId,
        confirmationState: 'none',
        updatedAt: new Date(),
      },
      $unset: { leaseExpiresAt: '', leaseToken: '' },
    },
  )

  return res.matchedCount > 0
}

export async function isOwnDispatchedComment(
  provider: BotDispatchProvider,
  commentId: string | undefined,
): Promise<boolean> {
  if (!commentId) return false
  const found = await botDispatchDeliveries().findOne(
    { provider, commentId },
    { projection: { _id: 1 } },
  )

  return Boolean(found)
}
