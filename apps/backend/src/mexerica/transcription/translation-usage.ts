// The managed service's monthly translation characters, kept in the same monthly record as the
// minutes. A translation holds the most it can bill (source characters × targets) in one
// conditional write before it is sent; when it ends, the hold turns into the characters the
// provider billed, or is given back. A hold left by a stopped server is given back once stale.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import {
  ensureTranscriptionIndexes,
  transcriptionLedger,
  transcriptionQuotas,
  transcriptionUsage,
  usageId,
  usageMonth,
} from './store'

import type { TranscriptionUsage } from './types'
import type { MexericaTranslationSettings } from '@/config/mexerica-transcription'

type Settings = Pick<MexericaTranslationSettings, 'freeChars'>

/** A translation's hold: the monthly record it counts against and what it holds there. */
export type CharHold = { usageId: string; id: string; chars: number }

/** Longer than a translation may wait for the provider, so a running one is never given back. */
export const STALE_CHAR_HOLD_MS = 15 * 60_000

const ignoreDuplicate = (error: unknown) => {
  if (!(error instanceof MongoServerError && error.code === 11000)) throw error
}

/** A person's monthly billed characters: their quota when one was set, else the free ones. */
export async function limitChars(userId: string, settings: Settings): Promise<number> {
  const quota = await transcriptionQuotas().findOne({ _id: userId })

  return quota?.limitChars ?? settings.freeChars
}

/**
 * Holds `chars` this month. `full` when they do not fit whole in what is left; `deleted` when the
 * account's deletion was asked for, checked after the write so a month opened then never outlives
 * the erasure.
 */
export async function reserveChars(
  userId: string,
  chars: number,
  settings: Settings,
  now: Date,
): Promise<{ held: CharHold } | { held: null; reason: 'full' | 'deleted' }> {
  await ensureTranscriptionIndexes()
  const _id = usageId(userId, now)
  const id = randomUUID()
  const limit = await limitChars(userId, settings)

  await transcriptionUsage()
    .updateOne(
      { _id },
      {
        $setOnInsert: {
          userId,
          month: usageMonth(now),
          minutes: 0,
          reserved: 0,
          updatedAt: now,
        },
      },
      { upsert: true },
    )
    .catch(ignoreDuplicate)
  await releaseStaleCharHolds(now, { _id })
  const { modifiedCount } = await transcriptionUsage().updateOne(
    {
      _id,
      $expr: {
        $lte: [
          { $add: [{ $ifNull: ['$chars', 0] }, { $ifNull: ['$charsReserved', 0] }, chars] },
          limit,
        ],
      },
    },
    {
      $inc: { charsReserved: chars },
      $set: { [`charHolds.${id}`]: { chars, at: now }, updatedAt: now },
    },
  )

  if (await accountDeletionRequested(userId)) {
    await transcriptionUsage().deleteMany({ userId })

    return { held: null, reason: 'deleted' }
  }

  return modifiedCount === 1
    ? { held: { usageId: _id, id, chars } }
    : { held: null, reason: 'full' }
}

/**
 * Ends a hold: `billed` turns it into used characters, null gives it back. The person is never
 * charged past what was held; the rest is the operator's. The characters past the free ones are
 * noted in the same write, so the ledger gets them once even if this server stops right after.
 */
export async function settleChars(
  hold: CharHold,
  billed: number | null,
  settings: Settings,
  now: Date,
): Promise<void> {
  const field = `charHolds.${hold.id}`
  const charged = billed ?? 0
  const used = Math.min(charged, hold.chars)
  const before = { $ifNull: ['$chars', 0] }
  const after = { $add: [before, used] }

  await transcriptionUsage().updateOne({ _id: hold.usageId, [field]: { $exists: true } }, [
    {
      $set: {
        charsReserved: { $subtract: [{ $ifNull: ['$charsReserved', 0] }, hold.chars] },
        chars: after,
        charsAbsorbed: { $add: [{ $ifNull: ['$charsAbsorbed', 0] }, charged - used] },
        updatedAt: now,
        [`charsBilled.${hold.id}`]: {
          entry: `chars:${hold.id}`,
          past: { $max: [0, { $subtract: [after, { $max: [settings.freeChars, before] }] }] },
          at: now,
        },
      },
    },
    { $unset: field },
  ])
  const usage = await transcriptionUsage().findOne({ _id: hold.usageId })

  if (usage?.charsBilled?.[hold.id]) await charsToLedger(usage, hold.id)
}

/** Writes a settled translation's characters past the free ones to the ledger, then forgets it. */
async function charsToLedger(usage: TranscriptionUsage, holdId: string) {
  const note = usage.charsBilled?.[holdId]

  if (!note) return
  if (note.past > 0) {
    await transcriptionLedger()
      .insertOne({
        _id: note.entry,
        userId: usage.userId,
        month: usage.month,
        minutes: 0,
        unit: 'chars',
        chars: note.past,
        at: note.at,
      })
      .catch(ignoreDuplicate)
    if (await accountDeletionRequested(usage.userId)) {
      await transcriptionLedger().deleteOne({ _id: note.entry })
    }
  }
  await transcriptionUsage().updateOne(
    { _id: usage._id, [`charsBilled.${holdId}.entry`]: note.entry },
    { $unset: { [`charsBilled.${holdId}`]: '' } },
  )
}

/**
 * Gives back the holds older than any translation may run and writes to the ledger the settled
 * ones a stopped server had not written yet; `only` narrows it to one monthly record.
 */
export async function releaseStaleCharHolds(
  now: Date,
  only: { _id?: string } = {},
): Promise<number> {
  let released = 0
  const left = transcriptionUsage().find({
    ...only,
    $or: [{ charsReserved: { $gt: 0 } }, { charsBilled: { $exists: true, $ne: {} } }],
  })

  for await (const usage of left) {
    for (const holdId of Object.keys(usage.charsBilled ?? {})) await charsToLedger(usage, holdId)
    for (const [holdId, hold] of Object.entries(usage.charHolds ?? {})) {
      if (hold.at.getTime() > now.getTime() - STALE_CHAR_HOLD_MS) continue
      const field = `charHolds.${holdId}`
      const { modifiedCount } = await transcriptionUsage().updateOne(
        { _id: usage._id, [field]: { $exists: true } },
        { $inc: { charsReserved: -hold.chars }, $unset: { [field]: '' }, $set: { updatedAt: now } },
      )

      released += modifiedCount
    }
  }

  return released
}

/** A person's translation characters this month, as their app shows them. */
export async function monthChars(userId: string, settings: Settings, now: Date) {
  const usage = await transcriptionUsage().findOne({ _id: usageId(userId, now) })

  return {
    month: usageMonth(now),
    usedChars: usage?.chars ?? 0,
    reservedChars: usage?.charsReserved ?? 0,
    limitChars: await limitChars(userId, settings),
  }
}
