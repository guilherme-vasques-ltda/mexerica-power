import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { setupBotDispatchSessionIndexes } from './session-reservation'

import type { Collection } from 'mongodb'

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
  leaseToken?: string
  leaseExpiresAt?: Date
  sessionId?: string
  confirmationState?: BotDispatchConfirmationState
  confirmationLeaseToken?: string
  confirmationLeaseExpiresAt?: Date
  commentId?: string
  createdAt: Date
  updatedAt: Date
}

export class BotDispatchTransientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BotDispatchTransientError'
  }
}

const RETENTION_SECONDS = 30 * 86_400
const LEASE_MS = 2 * 60_000

// Literal collection name so MEP-183 registry.test.ts tracks it.
export const botDispatchDeliveries = (): Collection<BotDispatchDeliveryDoc> =>
  db().collection<BotDispatchDeliveryDoc>('mexerica_bot_dispatch_deliveries')

export async function setupBotDispatchIndexes(): Promise<void> {
  await botDispatchDeliveries().createIndex(
    { createdAt: 1 },
    { expireAfterSeconds: RETENTION_SECONDS, name: 'bot_dispatch_deliveries_ttl' },
  )
  await botDispatchDeliveries().createIndex({ teamId: 1 }, { name: 'bot_dispatch_deliveries_team' })
  await botDispatchDeliveries().createIndex(
    { ownerId: 1 },
    { name: 'bot_dispatch_deliveries_owner' },
  )
  await botDispatchDeliveries().createIndex(
    { provider: 1, deliveryId: 1, sessionId: 1 },
    {
      name: 'bot_dispatch_deliveries_session',
      partialFilterExpression: { sessionId: { $type: 'string' } },
    },
  )
  await botDispatchDeliveries().createIndex(
    { provider: 1, commentId: 1 },
    {
      name: 'bot_dispatch_deliveries_comment',
      partialFilterExpression: { commentId: { $type: 'string' } },
    },
  )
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

export type ClaimConfirmationOutcome = { kind: 'claimed'; leaseToken: string } | { kind: 'skip' }

export async function claimBotDispatchConfirmation(
  input: BotDispatchDeliveryKey,
  now = new Date(),
): Promise<ClaimConfirmationOutcome> {
  const leaseToken = randomUUID()
  const confirmationLeaseExpiresAt = new Date(now.getTime() + LEASE_MS)
  const claimed = await botDispatchDeliveries().findOneAndUpdate(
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
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  )

  return claimed ? { kind: 'claimed', leaseToken } : { kind: 'skip' }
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
