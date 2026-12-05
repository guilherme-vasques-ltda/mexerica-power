// The managed service's monthly minutes per person. A file holds its minutes before anything is
// sent, in one conditional write, so two files never share the room; when it ends, the hold turns
// into the minutes the provider billed, or is given back. Holds are kept by queue record, so each
// is taken and settled once, and one whose record is gone is given back by the sweep.
import { MongoServerError } from 'mongodb'

import { logEvent } from '@/lib/observability'

import { transcriptionJobs } from './jobs'
import {
  ensureTranscriptionIndexes,
  transcriptionAlerts,
  transcriptionLedger,
  transcriptionQuotas,
  transcriptionUsage,
  usageId,
  usageMonth,
} from './store'

import type { TranscriptionJob } from './jobs'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

/** The key revision of a record paid by the operator; a person's own key revisions are UUIDs. */
export const MANAGED_REVISION = 'managed'
/** A hold whose record is gone is given back only past this, so a settle under way wins. */
const STALE_HOLD_MS = 10 * 60_000
const ALERT_EVERY_MS = 60 * 60_000

type Settings = Pick<MexericaTranscriptionSettings, 'freeMinutes' | 'alertMinutes'>
type Job = Pick<TranscriptionJob, '_id' | 'ownerId' | 'seconds' | 'createdAt'>

/** Whole minutes, at least one: what a file holds, and what it costs without a billed length. */
export const minutesOf = (seconds: number) => Math.max(1, Math.ceil(seconds / 60))

/** A person's monthly minutes: their quota when one was set, else the operator's free ones. */
export async function limitMinutes(userId: string, settings: Settings): Promise<number> {
  const quota = await transcriptionQuotas().findOne({ _id: userId })

  return quota ? quota.limitMinutes : settings.freeMinutes
}

/** The month a record counts against: the month its message arrived, whenever it ends. */
const usageOf = (job: Job) => ({
  _id: usageId(job.ownerId, job.createdAt),
  month: usageMonth(job.createdAt),
})

/** Holds the file's minutes; false when they do not fit whole in what is left this month. */
export async function reserveMinutes(job: Job, settings: Settings, now: Date): Promise<boolean> {
  await ensureTranscriptionIndexes()
  const { _id, month } = usageOf(job)
  const minutes = minutesOf(job.seconds)
  const limit = await limitMinutes(job.ownerId, settings)
  const hold = `holds.${job._id}`

  await transcriptionUsage().updateOne(
    { _id },
    {
      $setOnInsert: { userId: job.ownerId, month, minutes: 0, reserved: 0, updatedAt: now },
    },
    { upsert: true },
  )
  const held = await transcriptionUsage().updateOne(
    {
      _id,
      [hold]: { $exists: false },
      $expr: { $lte: [{ $add: ['$minutes', '$reserved', minutes] }, limit] },
    },
    { $inc: { reserved: minutes }, $set: { [hold]: { minutes, at: now }, updatedAt: now } },
  )

  if (held.modifiedCount === 1) return true

  // A retry of the same record already holds its minutes.
  return (await transcriptionUsage().countDocuments({ _id, [hold]: { $exists: true } })) === 1
}

/**
 * Ends the file's hold: `billedSeconds` turns it into used minutes, null gives it back. Done once;
 * the minutes past the free ones are written to the ledger for the commercial server.
 */
export async function settleMinutes(
  job: Job,
  billedSeconds: number | null,
  settings: Settings,
  now: Date,
): Promise<void> {
  const { _id, month } = usageOf(job)
  const hold = `holds.${job._id}`
  const held = (await transcriptionUsage().findOne({ _id, [hold]: { $exists: true } }))?.holds?.[
    job._id
  ]?.minutes

  if (held === undefined) return
  const used = billedSeconds === null ? 0 : minutesOf(billedSeconds)
  // The hold never changes once taken, and the update matches only while it is there.
  const before = await transcriptionUsage().findOneAndUpdate(
    { _id, [hold]: { $exists: true } },
    { $inc: { reserved: -held, minutes: used }, $unset: { [hold]: '' }, $set: { updatedAt: now } },
    { returnDocument: 'before' },
  )

  if (!before || used === 0) return
  const past = Math.max(0, before.minutes + used - Math.max(settings.freeMinutes, before.minutes))

  if (past > 0) {
    await transcriptionLedger()
      .insertOne({
        _id: `${job._id}:${job.createdAt.getTime()}`,
        userId: job.ownerId,
        month,
        minutes: past,
        at: now,
      })
      .catch((error: unknown) => {
        if (!(error instanceof MongoServerError && error.code === 11000)) throw error
      })
  }
  await warnPastAlert(settings.alertMinutes, month, now)
}

/** Gives back the holds of records that are gone, left by a server that stopped mid-file. */
export async function releaseStaleHolds(now: Date): Promise<number> {
  let released = 0

  for await (const usage of transcriptionUsage().find({ reserved: { $gt: 0 } })) {
    for (const [jobId, hold] of Object.entries(usage.holds ?? {})) {
      if (hold.at.getTime() > now.getTime() - STALE_HOLD_MS) continue
      if (await transcriptionJobs().countDocuments({ _id: jobId }, { limit: 1 })) continue
      const field = `holds.${jobId}`
      const { modifiedCount } = await transcriptionUsage().updateOne(
        { _id: usage._id, [field]: { $exists: true } },
        { $inc: { reserved: -hold.minutes }, $unset: { [field]: '' }, $set: { updatedAt: now } },
      )

      released += modifiedCount
    }
  }

  return released
}

/** A person's minutes this month, as their app shows them. */
export async function monthUsage(userId: string, settings: Settings, now: Date) {
  const usage = await transcriptionUsage().findOne({ _id: usageId(userId, now) })

  return {
    month: usageMonth(now),
    usedMinutes: usage?.minutes ?? 0,
    reservedMinutes: usage?.reserved ?? 0,
    limitMinutes: await limitMinutes(userId, settings),
  }
}

/** Warns the operator, at most once an hour across every server, past the month's alert. */
export async function warnPastAlert(alertMinutes: number | null, month: string, now: Date) {
  if (alertMinutes === null) return false
  const [total] = await transcriptionUsage()
    .aggregate<{ minutes: number }>([
      { $match: { month } },
      { $group: { _id: null, minutes: { $sum: '$minutes' } } },
    ])
    .toArray()

  if ((total?.minutes ?? 0) < alertMinutes) return false
  try {
    const claimed = await transcriptionAlerts().updateOne(
      { _id: 'usage', at: { $lte: new Date(now.getTime() - ALERT_EVERY_MS) } },
      { $set: { at: now } },
      { upsert: true },
    )

    if (claimed.modifiedCount + claimed.upsertedCount !== 1) return false
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return false
    throw error
  }
  logEvent('warn', 'mexerica.transcription.usage_alert', { minutes: total!.minutes, alertMinutes })

  return true
}
