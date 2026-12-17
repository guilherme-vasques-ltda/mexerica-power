import { createHash } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export type BotDispatchProvider = 'github' | 'linear'

export type BotDispatchDeliveryStatus = 'pending' | 'dispatched' | 'confirmed'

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
  leaseExpiresAt?: Date
  sessionId?: string
  commentId?: string
  createdAt: Date
  updatedAt: Date
}

export type BotDispatchSessionDoc = {
  _id: string
  teamId: string
  ownerId: string
  botId: string
  resourceKey: string
  sessionId: string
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

// Literal collection names so MEP-183 registry.test.ts tracks both collections.
export const botDispatchDeliveries = (): Collection<BotDispatchDeliveryDoc> =>
  db().collection<BotDispatchDeliveryDoc>('mexerica_bot_dispatch_deliveries')

export const botDispatchSessions = (): Collection<BotDispatchSessionDoc> =>
  db().collection<BotDispatchSessionDoc>('mexerica_bot_dispatch_sessions')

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
    { provider: 1, commentId: 1 },
    {
      name: 'bot_dispatch_deliveries_comment',
      partialFilterExpression: { commentId: { $type: 'string' } },
    },
  )
  await botDispatchSessions().createIndex({ teamId: 1 }, { name: 'bot_dispatch_sessions_team' })
  await botDispatchSessions().createIndex({ ownerId: 1 }, { name: 'bot_dispatch_sessions_owner' })
}

export function buildDeliveryKey(input: BotDispatchDeliveryKey): string {
  return createHash('sha256')
    .update(JSON.stringify([input.provider, input.deliveryId, input.resourceKey, input.botId]))
    .digest('hex')
}

export function buildSessionReservationKey(
  teamId: string,
  botId: string,
  resourceKey: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify(['mexerica-bot-dispatch-session', teamId, botId, resourceKey]))
    .digest('hex')
}

export type ClaimDeliveryOutcome =
  | { kind: 'claimed' }
  | { kind: 'already_dispatched'; sessionId: string; commentPosted: boolean }
  | { kind: 'in_flight' }

export async function claimBotDispatchDelivery(
  input: BotDispatchDeliveryKey & { teamId: string; ownerId: string },
  now = new Date(),
): Promise<ClaimDeliveryOutcome> {
  const key = buildDeliveryKey(input)
  const leaseExpiresAt = new Date(now.getTime() + LEASE_MS)

  try {
    await botDispatchDeliveries().insertOne({
      _id: key,
      ...input,
      status: 'pending',
      leaseExpiresAt,
      createdAt: now,
      updatedAt: now,
    })

    return { kind: 'claimed' }
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
  }

  const taken = await botDispatchDeliveries().findOneAndUpdate(
    { _id: key, status: 'pending', leaseExpiresAt: { $lte: now } },
    { $set: { leaseExpiresAt, updatedAt: now } },
    { returnDocument: 'after' },
  )

  if (taken) return { kind: 'claimed' }

  const existing = await botDispatchDeliveries().findOne({ _id: key })

  if (existing && existing.status !== 'pending' && existing.sessionId) {
    return {
      kind: 'already_dispatched',
      sessionId: existing.sessionId,
      commentPosted: existing.status === 'confirmed',
    }
  }

  return { kind: 'in_flight' }
}

export async function releaseBotDispatchDelivery(input: BotDispatchDeliveryKey): Promise<void> {
  await botDispatchDeliveries().deleteOne({ _id: buildDeliveryKey(input), status: 'pending' })
}

export async function markBotDispatchDispatched(
  input: BotDispatchDeliveryKey,
  sessionId: string,
): Promise<void> {
  await botDispatchDeliveries().updateOne(
    { _id: buildDeliveryKey(input) },
    {
      $set: { status: 'dispatched', sessionId, updatedAt: new Date() },
      $unset: { leaseExpiresAt: '' },
    },
  )
}

export async function markBotDispatchConfirmed(
  input: BotDispatchDeliveryKey,
  commentId?: string,
): Promise<void> {
  await botDispatchDeliveries().updateOne(
    { _id: buildDeliveryKey(input) },
    {
      $set: {
        status: 'confirmed',
        ...(commentId ? { commentId } : {}),
        updatedAt: new Date(),
      },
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

export async function reserveBotResourceSession(input: {
  teamId: string
  ownerId: string
  botId: string
  resourceKey: string
  candidateSessionId: string
}): Promise<string> {
  const _id = buildSessionReservationKey(input.teamId, input.botId, input.resourceKey)
  const now = new Date()
  const doc = await botDispatchSessions().findOneAndUpdate(
    { _id },
    {
      $setOnInsert: {
        _id,
        teamId: input.teamId,
        ownerId: input.ownerId,
        botId: input.botId,
        resourceKey: input.resourceKey,
        sessionId: input.candidateSessionId,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  return doc?.sessionId ?? input.candidateSessionId
}

export async function replaceArchivedBotResourceSession(input: {
  teamId: string
  botId: string
  resourceKey: string
  previousSessionId: string
  nextSessionId: string
}): Promise<string> {
  const _id = buildSessionReservationKey(input.teamId, input.botId, input.resourceKey)
  const updated = await botDispatchSessions().findOneAndUpdate(
    { _id, sessionId: input.previousSessionId },
    { $set: { sessionId: input.nextSessionId, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (updated) return updated.sessionId
  const current = await botDispatchSessions().findOne({ _id }, { projection: { sessionId: 1 } })

  return current?.sessionId ?? input.nextSessionId
}
