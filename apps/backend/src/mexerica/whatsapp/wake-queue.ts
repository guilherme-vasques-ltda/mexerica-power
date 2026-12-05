// Where the bot's wake-ups stand, one record per bot: the received messages already looked at
// (a cursor over the inbox, so nothing is copied and nothing is enqueued apart from storing the
// message), when an interval wake is next due, and which server copy is looking now.
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { inboxMessages, isDuplicate } from './inbox-docs'

import type { MessageDoc } from './inbox-docs'

export type WakeCursor = { at: Date; id: ObjectId }

export type WakeDoc = {
  _id: string
  /** The inbox the cursor walks; a new inbox (a new number) starts again from its first look. */
  inboxId: ObjectId
  cursor: WakeCursor
  nextWakeAt: Date | null
  lease: { id: string; until: Date } | null
  updatedAt: Date
}

/** Longer than any look at one bot takes; a lease older than this was left by a copy that died. */
export const WAKE_LEASE_MS = 10 * 60_000

export const wakeStates = () => db().collection<WakeDoc>('mexerica_whatsapp_wakes')

const startAt = (now: Date): WakeCursor => ({
  at: now,
  id: ObjectId.createFromTime(Math.floor(now.getTime() / 1000)),
})

/**
 * Takes the bot's wake record for one look, or null when another copy holds it. A bot seen for
 * the first time, or on a new inbox, starts at `now`: what arrived before is never a reason to
 * wake it.
 */
export async function claimWake(
  botId: string,
  inboxId: ObjectId,
  now: Date,
): Promise<(WakeDoc & { leaseId: string }) | null> {
  const states = wakeStates()

  try {
    await states.updateOne(
      { _id: botId },
      {
        $setOnInsert: {
          inboxId,
          cursor: startAt(now),
          nextWakeAt: null,
          lease: null,
          updatedAt: now,
        },
      },
      { upsert: true },
    )
  } catch (error) {
    if (!isDuplicate(error)) throw error
  }
  await states.updateOne(
    { _id: botId, inboxId: { $ne: inboxId }, lease: null },
    { $set: { inboxId, cursor: startAt(now), nextWakeAt: null, updatedAt: now } },
  )
  const leaseId = randomUUID()
  const doc = await states.findOneAndUpdate(
    { _id: botId, inboxId, $or: [{ lease: null }, { 'lease.until': { $lte: now } }] },
    { $set: { lease: { id: leaseId, until: new Date(now.getTime() + WAKE_LEASE_MS) } } },
    { returnDocument: 'after' },
  )

  return doc ? { ...doc, leaseId } : null
}

/** Moves past what this look took; false when the lease was lost and another copy took over. */
export async function advanceWake(
  botId: string,
  leaseId: string,
  cursor: WakeCursor,
  nextWakeAt: Date | null,
  now: Date,
): Promise<boolean> {
  const { modifiedCount } = await wakeStates().updateOne(
    { _id: botId, 'lease.id': leaseId },
    { $set: { cursor, nextWakeAt, updatedAt: now } },
  )

  return modifiedCount === 1
}

export async function releaseWake(botId: string, leaseId: string): Promise<void> {
  await wakeStates().updateOne({ _id: botId, 'lease.id': leaseId }, { $set: { lease: null } })
}

/** Messages others sent to the inbox after the cursor, oldest first, received up to `upTo`. */
export function receivedAfter(
  inboxId: ObjectId,
  cursor: WakeCursor,
  upTo: Date,
  limit: number,
): Promise<Pick<MessageDoc, '_id' | 'contactId' | 'receivedAt'>[]> {
  return inboxMessages()
    .find(
      {
        inboxId,
        fromMe: false,
        receivedAt: { $lte: upTo },
        $or: [
          { receivedAt: { $gt: cursor.at } },
          { receivedAt: cursor.at, _id: { $gt: cursor.id } },
        ],
      },
      { projection: { _id: 1, contactId: 1, receivedAt: 1 } },
    )
    .sort({ receivedAt: 1, _id: 1 })
    .limit(limit)
    .toArray()
}
