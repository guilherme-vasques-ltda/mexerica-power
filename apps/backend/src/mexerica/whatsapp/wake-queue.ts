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

/** How long a lease lasts unless renewed; the copy that holds it renews it while it works. */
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

/** Keeps the lease while the copy still works; false once another copy took it. */
export async function renewWake(botId: string, leaseId: string, now: Date): Promise<boolean> {
  const { matchedCount } = await wakeStates().updateOne(
    { _id: botId, 'lease.id': leaseId },
    { $set: { 'lease.until': leaseUntil(now) } },
  )

  return matchedCount === 1
}

export async function setNextWake(botId: string, leaseId: string, at: Date | null, now: Date) {
  await wakeStates().updateOne(
    { _id: botId, 'lease.id': leaseId },
    { $set: { nextWakeAt: at, updatedAt: now } },
  )
}

export async function releaseWake(botId: string, leaseId: string): Promise<void> {
  await wakeStates().updateOne({ _id: botId, 'lease.id': leaseId }, { $set: { lease: null } })
}

type Pending = Pick<MessageDoc, '_id' | 'contactId' | 'wake'>

/**
 * Hands the oldest messages still waiting to wake the bot to this look, each to one look only,
 * whatever order other copies stored them in. Returns those this look took.
 */
export async function takeWakes(
  inboxId: ObjectId,
  leaseId: string,
  limit: number,
): Promise<Pending[]> {
  const waiting = { inboxId, wake: { $exists: true }, 'wake.takenBy': { $exists: false } }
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
    { $set: { 'wake.takenBy': leaseId } },
  )

  return inboxMessages()
    .find(
      { _id: { $in: ids }, 'wake.takenBy': leaseId },
      { projection: { _id: 1, contactId: 1, wake: 1 } },
    )
    .sort({ receivedAt: 1, _id: 1 })
    .toArray()
}
