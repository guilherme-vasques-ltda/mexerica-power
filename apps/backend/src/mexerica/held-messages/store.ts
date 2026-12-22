// Webhook deliveries held because they read like an order planted for the Bot (MEP-1558): one record
// each, waiting for the owner of the conversation to run it or mark it as read.
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { readPendingUserMessages } from '@/lib/agent/pending-queue'
import { db } from '@/lib/db'

import type { OutsideSpan } from '../outside-content'

export const HELD_PER_TRIGGER_PER_HOUR = 20
const HOUR_MS = 3_600_000

export const DECIDED_RETENTION_MS = 30 * 24 * HOUR_MS
/** A run that never said how it ended may be taken again; its fire id keeps it from running twice. */
export const RELEASE_LEASE_MS = 2 * 60_000
/** How long a released message may be in neither the queue nor its conversation. */
export const LOST_AFTER_MS = 10 * 60_000
const LIST_MAX = 100

export type HeldMessageState = 'held' | 'releasing' | 'released' | 'read'

export type HeldMessage = {
  _id: ObjectId
  teamId: string
  /** The owner of the conversation when it was held or last listed; who owns it now decides. */
  userId: string
  sessionId: string
  triggerId: string
  /** The id its message has once delivered, however often it is tried. */
  messageId: string
  triggerName: string
  source?: string
  event?: string
  /** Same delivery, same key: a repeated one is not held twice. */
  deliveryKey?: string
  /** The message as the Bot would have got it, and where the event's words are in it. */
  text?: string
  spans?: OutsideSpan[]
  excerpt?: string
  state: HeldMessageState
  claimId?: string
  claimedAt?: Date
  heldAt: Date
  decidedAt?: Date
  /** When a released one was first found in neither the queue nor its conversation. */
  missingSince?: Date
  /** One read or delivered is removed by a TTL index at this time; any other never is. */
  expireAt?: Date
}

export const heldFireId = (_id: ObjectId) => `held:${_id.toHexString()}`

export type HeldOwner = { teamId: string; userId: string }

type HeldRate = { _id: string; teamId: string; userId: string; at: Date[]; expireAt: Date }

export const heldMessages = () => db().collection<HeldMessage>('mexerica_held_messages')
export const heldMessageRates = () => db().collection<HeldRate>('mexerica_held_message_rates')

export async function setupHeldMessageIndexes(): Promise<void> {
  await heldMessages().createIndex(
    { triggerId: 1, deliveryKey: 1 },
    {
      name: 'held_message_delivery',
      unique: true,
      partialFilterExpression: { deliveryKey: { $exists: true } },
    },
  )
  await heldMessages().createIndex(
    { teamId: 1, state: 1, sessionId: 1, heldAt: -1 },
    { name: 'held_message_conversation' },
  )
  await heldMessages().createIndex({ messageId: 1 }, { name: 'held_message_id', unique: true })
  await heldMessages().createIndex(
    { expireAt: 1 },
    { name: 'held_message_expire', expireAfterSeconds: 0 },
  )
  await heldMessageRates().createIndex(
    { expireAt: 1 },
    { name: 'held_message_rate_expire', expireAfterSeconds: 0 },
  )
}

export const isDuplicateKey = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === 11000

/**
 * Takes one of the Trigger's places in the last hour, or says in how many seconds one opens. The
 * filter and the push are one write, so deliveries arriving together cannot pass the limit.
 */
export async function takeHeldPlace(
  row: Pick<HeldMessage, 'triggerId' | 'teamId' | 'userId'>,
  now: Date,
): Promise<{ taken: true } | { taken: false; retryAfterSeconds: number }> {
  const { triggerId, teamId, userId } = row
  const hourAgo = new Date(now.getTime() - HOUR_MS)
  const take = (upsert: boolean) =>
    heldMessageRates().updateOne(
      {
        _id: triggerId,
        $or: [
          { [`at.${String(HELD_PER_TRIGGER_PER_HOUR - 1)}`]: { $exists: false } },
          { 'at.0': { $lte: hourAgo } },
        ],
      },
      {
        $push: { at: { $each: [now], $slice: -HELD_PER_TRIGGER_PER_HOUR } },
        $set: { teamId, userId, expireAt: new Date(now.getTime() + HOUR_MS) },
      },
      { upsert },
    )

  try {
    await take(true)

    return { taken: true }
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
  }
  // The row exists: either another delivery just created it, or the hour is full.
  if ((await take(false)).matchedCount > 0) return { taken: true }
  const oldest = (await heldMessageRates().findOne({ _id: triggerId }))?.at[0]
  const opens = oldest ? oldest.getTime() + HOUR_MS - now.getTime() : 0

  return { taken: false, retryAfterSeconds: Math.max(1, Math.ceil(opens / 1000)) }
}

const undecided = (now: Date) => ({
  $or: [
    { state: 'held' as const },
    {
      state: 'releasing' as const,
      claimedAt: { $lte: new Date(now.getTime() - RELEASE_LEASE_MS) },
    },
  ],
})

/** Which of these conversations the person owns now: a group chat may have changed hands. */
async function ownedSessions({ teamId, userId }: HeldOwner, sessionIds: string[]) {
  if (sessionIds.length === 0) return []
  const owned = await agentConversations()
    .find({ sessionId: { $in: sessionIds }, teamId, userId }, { projection: { sessionId: 1 } })
    .toArray()

  return owned.map((row) => row.sessionId)
}

/** What waits for this person, and what was marked as read in the last 30 days, newest first. */
export async function listHeldMessages(owner: HeldOwner, now: Date): Promise<HeldMessage[]> {
  const { teamId, userId } = owner
  const sessionIds = await ownedSessions(
    owner,
    await heldMessages().distinct('sessionId', {
      teamId,
      $or: [{ state: { $ne: 'released' } }, { expireAt: { $exists: false } }],
    }),
  )

  if (sessionIds.length === 0) return []
  const mine = { teamId, sessionId: { $in: sessionIds } }

  // Its records go with the account of who owns the conversation now.
  await heldMessages().updateMany({ ...mine, userId: { $ne: userId } }, { $set: { userId } })
  await followReleased(owner, mine, now)
  const read = (filter: object) =>
    heldMessages()
      .find({ ...mine, ...filter })
      .sort({ heldAt: -1 })
      .limit(LIST_MAX)
      .toArray()
  const [waiting, seen] = await Promise.all([read(undecided(now)), read({ state: 'read' })])

  // Asked again after reading: whoever just handed the chat over gets nothing that came since.
  const still = new Set(await ownedSessions(owner, sessionIds))

  return [...waiting, ...seen].filter((row) => still.has(row.sessionId))
}

export async function findHeldMessage(owner: HeldOwner, _id: ObjectId) {
  const row = await heldMessages().findOne({ _id, teamId: owner.teamId })

  return row && (await ownedSessions(owner, [row.sessionId])).length > 0 ? row : null
}

/** Takes a held message to run it. One caller at a time gets it; null when it is not free. */
export const claimHeldMessage = (_id: ObjectId, now: Date) =>
  heldMessages().findOneAndUpdate(
    { _id, ...undecided(now) },
    { $set: { state: 'releasing', claimedAt: now, claimId: new ObjectId().toHexString() } },
    { returnDocument: 'after' },
  )

/** It was handed to the Bot. Its text stays until the conversation has it (`followReleased`). */
export const settleReleased = (row: HeldMessage, now: Date) =>
  heldMessages().updateOne(
    { _id: row._id, claimId: row.claimId },
    { $set: { state: 'released', decidedAt: now }, $unset: { claimId: '', claimedAt: '' } },
  )

/** It could not be handed over: it goes back to waiting, as it was. */
export const returnToHeld = (row: HeldMessage) =>
  heldMessages().updateOne(
    { _id: row._id, claimId: row.claimId, state: 'releasing' },
    { $set: { state: 'held' }, $unset: { claimId: '', claimedAt: '' } },
  )

/** Marked as read: kept in the conversation's history for 30 days, and never run. */
export const markHeldRead = (_id: ObjectId, now: Date) =>
  heldMessages().findOneAndUpdate(
    { _id, ...undecided(now) },
    {
      $set: {
        state: 'read',
        decidedAt: now,
        expireAt: new Date(now.getTime() + DECIDED_RETENTION_MS),
      },
      $unset: { claimId: '', claimedAt: '' },
    },
    { returnDocument: 'after' },
  )

/** The queue will not deliver it after all (its automation was turned off meanwhile): it waits again. */
export const reopenHeld = (messageId: string) =>
  heldMessages().updateOne(
    { messageId, state: { $in: ['releasing', 'released'] } },
    {
      $set: { state: 'held' },
      $unset: { claimId: '', claimedAt: '', decidedAt: '', expireAt: '', missingSince: '' },
    },
  )

/**
 * Follows what was released until it reaches its conversation. One that is there is done with. One
 * neither there nor in the queue for a while was lost with a server that stopped: it waits again.
 */
async function followReleased(
  { userId }: HeldOwner,
  mine: { teamId: string; sessionId: { $in: string[] } },
  now: Date,
): Promise<void> {
  const rows = await heldMessages()
    .find({ ...mine, state: 'released', expireAt: { $exists: false } })
    .limit(LIST_MAX)
    .toArray()

  for (const { _id, sessionId, messageId, missingSince } of rows) {
    if (await agentMessages().findOne({ sessionId, messageId }, { projection: { _id: 1 } })) {
      await heldMessages().updateOne(
        { _id, state: 'released' },
        {
          $set: { expireAt: new Date(now.getTime() + DECIDED_RETENTION_MS) },
          $unset: { text: '', spans: '', excerpt: '', missingSince: '' },
        },
      )
      continue
    }
    const queued = await readPendingUserMessages(userId, sessionId)

    // Redis did not answer: nothing is known, so nothing changes.
    if (queued === null) continue
    if (queued.some((message) => message.id === messageId)) {
      if (missingSince) await heldMessages().updateOne({ _id }, { $unset: { missingSince: '' } })
      continue
    }
    // Between leaving the queue and reaching the conversation it is in neither for a moment.
    if (!missingSince)
      await heldMessages().updateOne({ _id, state: 'released' }, { $set: { missingSince: now } })
    else if (now.getTime() - missingSince.getTime() >= LOST_AFTER_MS) await reopenHeld(messageId)
  }
}
