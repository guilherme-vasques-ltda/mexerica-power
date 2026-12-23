// The managed service's monthly minutes per person. A file holds its minutes before anything is
// sent, in one conditional write, so two files never share the room; when it ends, the hold turns
// into the minutes the provider billed, or is given back. Holds are kept by queue record, so each
// is taken and settled once, and one whose record is gone is given back by the sweep.
import { createHash } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { logEvent } from '@/lib/observability'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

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
import { releaseStaleCharHolds } from './translation-usage'

import type { TranscriptionJob } from './jobs'
import type { TranscriptionUsage } from './types'
import type { Filter } from 'mongodb'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

const MANAGED = 'managed:'

/**
 * The key revision of a record paid by the operator: a short hash of the operator's key, so a file
 * started with one key never goes on with another. A person's own key revisions are UUIDs.
 */
export const managedRevision = (key: string) =>
  `${MANAGED}${createHash('sha256').update(key).digest('hex').slice(0, 16)}`
export const isManaged = (revision: string | undefined) => Boolean(revision?.startsWith(MANAGED))
/** A hold whose record is gone is given back only past this, so a settle under way wins. */
const STALE_HOLD_MS = 10 * 60_000
const ALERT_EVERY_MS = 60 * 60_000

type Settings = Pick<MexericaTranscriptionSettings, 'freeMinutes' | 'alertMinutes'>
type Job = Pick<TranscriptionJob, '_id' | 'ownerId' | 'seconds' | 'createdAt'>

const ignoreDuplicate = (error: unknown) => {
  if (!(error instanceof MongoServerError && error.code === 11000)) throw error
}

/** Whole minutes, at least one: what a file holds, and what it costs without a billed length. */
export const minutesOf = (seconds: number) => Math.max(1, Math.ceil(seconds / 60))

/** A person's monthly minutes: their quota when one was set, else the operator's free ones. */
export async function limitMinutes(userId: string, settings: Settings): Promise<number> {
  const quota = await transcriptionQuotas().findOne({ _id: userId })

  return quota?.limitMinutes ?? settings.freeMinutes
}

/** The month a record counts against: the month its message arrived, whenever it ends. */
const usageOf = (job: Job) => ({
  _id: usageId(job.ownerId, job.createdAt),
  month: usageMonth(job.createdAt),
})

/**
 * Holds the file's minutes; false when they do not fit whole in what is left this month, or when
 * the account's deletion was asked for. The hold is the length the sender declares, so the minutes
 * the provider measured past it take room too, though the person does not pay for them.
 */
export async function reserveMinutes(job: Job, settings: Settings, now: Date): Promise<boolean> {
  return hold(job, settings, now)
}

/**
 * The same, for a received file, whose length is only what the sender declares: `wait` while
 * another file of the person holds minutes, so each starts knowing what the one before really took.
 */
export async function reserveInTurn(
  job: Job,
  settings: Settings,
  now: Date,
): Promise<boolean | 'wait'> {
  if (await hold(job, settings, now, { $or: [{ holds: { $exists: false } }, { holds: {} }] })) {
    return true
  }
  const usage = await transcriptionUsage().findOne({ _id: usageOf(job)._id })

  if (!usage) return false
  if (Object.keys(usage.holds ?? {}).length > 0) return 'wait'
  const taken = usage.minutes + (usage.absorbed ?? 0) + usage.reserved

  // It fits now: the file before this one ended between the two reads, so this one asks again.
  return taken + minutesOf(job.seconds) <= (await limitMinutes(job.ownerId, settings))
    ? 'wait'
    : false
}

async function hold(
  job: Job,
  settings: Settings,
  now: Date,
  only: Filter<TranscriptionUsage> = {},
): Promise<boolean> {
  await ensureTranscriptionIndexes()
  const { _id, month } = usageOf(job)
  const minutes = minutesOf(job.seconds)
  const limit = await limitMinutes(job.ownerId, settings)
  const field = `holds.${job._id}`

  // Two first files of a month may both insert: the loser finds the document there.
  await transcriptionUsage()
    .updateOne(
      { _id },
      { $setOnInsert: { userId: job.ownerId, month, minutes: 0, reserved: 0, updatedAt: now } },
      { upsert: true },
    )
    .catch(ignoreDuplicate)
  const held = await transcriptionUsage().updateOne(
    {
      ...only,
      _id,
      [field]: { $exists: false },
      $expr: {
        $lte: [{ $add: ['$minutes', { $ifNull: ['$absorbed', 0] }, '$reserved', minutes] }, limit],
      },
    },
    { $inc: { reserved: minutes }, $set: { [field]: { minutes, at: now }, updatedAt: now } },
  )

  // Checked after the write, so a month opened after the account's erasure never outlives it.
  if (await accountDeletionRequested(job.ownerId)) {
    await transcriptionUsage().deleteMany({ userId: job.ownerId })

    return false
  }
  if (held.modifiedCount === 1) return true

  // A retry of the same record already holds its minutes.
  return (await transcriptionUsage().countDocuments({ _id, [field]: { $exists: true } })) === 1
}

/**
 * Ends the file's hold: `billedSeconds` turns it into used minutes, null gives it back. The person
 * is never charged past what the file held; the rest is the operator's. One write ends the hold and
 * notes the minutes past the free ones, so a retry or the sweep writes them to the ledger once.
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

  if (held !== undefined) {
    const billed = billedSeconds === null ? 0 : minutesOf(billedSeconds)
    const used = Math.min(billed, held)
    const after = { $add: ['$minutes', used] }

    // The hold never changes once taken, and the update matches only while it is there.
    await transcriptionUsage().updateOne({ _id, [hold]: { $exists: true } }, [
      {
        $set: {
          reserved: { $subtract: ['$reserved', held] },
          minutes: after,
          absorbed: { $add: [{ $ifNull: ['$absorbed', 0] }, billed - used] },
          updatedAt: now,
          [`billed.${job._id}`]: {
            entry: `${job._id}:${job.createdAt.getTime()}`,
            past: {
              $max: [0, { $subtract: [after, { $max: [settings.freeMinutes, '$minutes'] }] }],
            },
            at: now,
          },
        },
      },
      { $unset: hold },
    ])
  }
  const usage = await transcriptionUsage().findOne({ _id })

  if (usage?.billed?.[job._id]) {
    await toLedger(usage, job._id)
    await warnPastAlert(settings.alertMinutes, month, now)
  }
}

/** Writes a settled file's minutes past the free ones to the ledger, then forgets the note. */
async function toLedger(usage: TranscriptionUsage, jobId: string) {
  const note = usage.billed?.[jobId]

  if (!note) return
  if (note.past > 0) {
    await transcriptionLedger()
      .insertOne({
        _id: note.entry,
        userId: usage.userId,
        month: usage.month,
        minutes: note.past,
        at: note.at,
      })
      .catch(ignoreDuplicate)
    // An entry written once the account's deletion was asked for never outlives its erasure.
    if (await accountDeletionRequested(usage.userId))
      await transcriptionLedger().deleteOne({ _id: note.entry })
  }
  await transcriptionUsage().updateOne(
    { _id: usage._id, [`billed.${jobId}.entry`]: note.entry },
    { $unset: { [`billed.${jobId}`]: '' } },
  )
}

/**
 * Gives back the holds of records that are gone, left by a server that stopped mid-file, and
 * writes to the ledger the settled files a stopped server had not written yet; translation
 * characters too.
 */
export async function releaseStaleHolds(now: Date): Promise<number> {
  let released = 0
  const left = transcriptionUsage().find({
    $or: [{ reserved: { $gt: 0 } }, { billed: { $exists: true, $ne: {} } }],
  })

  for await (const usage of left) {
    for (const jobId of Object.keys(usage.billed ?? {})) await toLedger(usage, jobId)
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

  return released + (await releaseStaleCharHolds(now))
}

/** A person's minutes this month, as their app shows them. */
export async function monthUsage(userId: string, settings: Settings, now: Date) {
  const usage = await transcriptionUsage().findOne({ _id: usageId(userId, now) })

  return {
    month: usageMonth(now),
    usedMinutes: (usage?.minutes ?? 0) + (usage?.absorbed ?? 0),
    reservedMinutes: usage?.reserved ?? 0,
    limitMinutes: await limitMinutes(userId, settings),
  }
}

/** Warns the operator, at most once an hour across every server, past the month's alert. */
export async function warnPastAlert(alertMinutes: number | null, month: string, now: Date) {
  if (alertMinutes === null) return false
  // The month is summed only once the last warning is an hour old, not on every file.
  const last = await transcriptionAlerts().findOne({ _id: 'usage' })

  if (last && last.at.getTime() > now.getTime() - ALERT_EVERY_MS) return false
  const [total] = await transcriptionUsage()
    .aggregate<{ minutes: number }>([
      { $match: { month } },
      {
        $group: {
          _id: null,
          minutes: { $sum: { $add: ['$minutes', { $ifNull: ['$absorbed', 0] }] } },
        },
      },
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
