// The bot's wake-ups: each received message that may wake the bot says so on itself as it is
// stored (`wake`), so there is no gap between storing and queueing and nothing is copied. One
// record per bot holds the lease of the copy looking at it and when an interval wake is due.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { inboxMessages, isDuplicate } from './inbox-docs'

import type { MessageDoc } from './inbox-docs'
import type { ObjectId } from 'mongodb'

export type WakeDoc = {
  _id: string
  nextWakeAt: Date | null
  lease: { id: string; until: Date } | null
  updatedAt: Date
}

/** Longer than one look takes; a lease or reservation older than this was left by a dead copy. */
export const WAKE_LEASE_MS = 10 * 60_000

export const wakeStates = () => db().collection<WakeDoc>('mexerica_whatsapp_wakes')

const leaseUntil = (now: Date) => new Date(now.getTime() + WAKE_LEASE_MS)

/** Takes the bot's wake record for one look, or null while another copy holds it. */
export async function claimWake(
  botId: string,
  now: Date,
): Promise<(WakeDoc & { leaseId: string }) | null> {
  try {
    await wakeStates().updateOne(
      { _id: botId },
      { $setOnInsert: { nextWakeAt: null, lease: null, updatedAt: now } },
      { upsert: true },
    )
  } catch (error) {
    if (!isDuplicate(error)) throw error
  }
  const leaseId = randomUUID()
  const doc = await wakeStates().findOneAndUpdate(
    { _id: botId, $or: [{ lease: null }, { 'lease.until': { $lte: now } }] },
    { $set: { lease: { id: leaseId, until: leaseUntil(now) } } },
    { returnDocument: 'after' },
  )

  return doc ? { ...doc, leaseId } : null
}

/** Starts the next interval period; false when this look no longer holds the lease. */
export async function setNextWake(
  botId: string,
  leaseId: string,
  at: Date,
  now: Date,
): Promise<boolean> {
  const { matchedCount } = await wakeStates().updateOne(
    { _id: botId, 'lease.id': leaseId, 'lease.until': { $gt: now } },
    { $set: { nextWakeAt: at, updatedAt: now } },
  )

  return matchedCount === 1
}

/** Keeps the lease for a turn still running; false once this look no longer holds it. */
export async function holdWake(botId: string, leaseId: string, now: Date): Promise<boolean> {
  const { matchedCount } = await wakeStates().updateOne(
    { _id: botId, 'lease.id': leaseId, 'lease.until': { $gt: now } },
    { $set: { 'lease.until': leaseUntil(now) } },
  )

  return matchedCount === 1
}

/** Whether this lease is still the bot's: a turn's tools work only while it is. */
export async function wakeHeld(botId: string, leaseId: string, now: Date): Promise<boolean> {
  const doc = await wakeStates().findOne(
    { _id: botId, 'lease.id': leaseId, 'lease.until': { $gt: now } },
    { projection: { _id: 1 } },
  )

  return doc !== null
}

export async function releaseWake(botId: string, leaseId: string): Promise<void> {
  await wakeStates().updateOne({ _id: botId, 'lease.id': leaseId }, { $set: { lease: null } })
}

export type PendingWake = Pick<MessageDoc, '_id' | 'contactId' | 'wake' | 'receivedAt'>

/**
 * Reserves the oldest messages still waiting to wake the bot for this look, each for one look
 * only, whatever order other copies stored them in. Returns those this look reserved.
 */
export async function reserveWakes(
  inboxId: ObjectId,
  leaseId: string,
  limit: number,
  now: Date,
): Promise<PendingWake[]> {
  const waiting = {
    inboxId,
    wake: { $exists: true },
    'wake.done': { $exists: false },
    $or: [{ 'wake.takenUntil': { $exists: false } }, { 'wake.takenUntil': { $lte: now } }],
  }
  const ids = (
    await inboxMessages()
      .find(waiting, { projection: { _id: 1 } })
      .sort({ receivedAt: 1, _id: 1 })
      .limit(limit)
      .toArray()
  ).map((m) => m._id)

  if (!ids.length) return []
  await inboxMessages().updateMany(
    { ...waiting, _id: { $in: ids } },
    { $set: { 'wake.takenBy': leaseId, 'wake.takenUntil': leaseUntil(now) } },
  )

  return inboxMessages()
    .find(
      { _id: { $in: ids }, 'wake.takenBy': leaseId },
      { projection: { _id: 1, contactId: 1, wake: 1, receivedAt: 1 } },
    )
    .sort({ receivedAt: 1, _id: 1 })
    .toArray()
}

/**
 * Settles what this look still holds, with its decision kept on each message: `wakes` true for
 * those in the batch, false for those dropped, and `batch` naming this look. They never wake the
 * bot again, and the batch can always be read back from them. Returns the ids settled into it;
 * a reservation that ran out, or went to another look, is not settled.
 */
export async function settleWakes(
  wakes: ObjectId[],
  dropped: ObjectId[],
  leaseId: string,
  now: () => Date,
): Promise<ObjectId[]> {
  const held = (ids: ObjectId[]) => ({
    _id: { $in: ids },
    'wake.takenBy': leaseId,
    'wake.takenUntil': { $gt: now() },
    'wake.done': { $exists: false },
  })
  const settle = (wakes: boolean) => ({
    $set: { 'wake.done': true as const, 'wake.batch': leaseId, 'wake.wakes': wakes },
  })

  if (dropped.length) await inboxMessages().updateMany(held(dropped), settle(false))
  if (wakes.length) await inboxMessages().updateMany(held(wakes), settle(true))

  return batchIds(leaseId)
}

/** The messages a look settled into its batch. */
export async function batchIds(leaseId: string): Promise<ObjectId[]> {
  const docs = await inboxMessages()
    .find({ 'wake.batch': leaseId, 'wake.wakes': true }, { projection: { _id: 1 } })
    .toArray()

  return docs.map((m) => m._id)
}

/** Gives back what a failed look reserved, for the next look. */
export async function unreserveWakes(ids: ObjectId[], leaseId: string): Promise<void> {
  await inboxMessages().updateMany(
    { _id: { $in: ids }, 'wake.takenBy': leaseId, 'wake.done': { $exists: false } },
    { $unset: { 'wake.takenBy': 1, 'wake.takenUntil': 1 } },
  )
}
