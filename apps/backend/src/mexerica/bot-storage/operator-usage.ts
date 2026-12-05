import { MongoServerError } from 'mongodb'

import { logEvent } from '@/lib/observability'

import { storageAlerts, storageUsage } from './store'

const ALERT_EVERY_MS = 60 * 60 * 1000

/**
 * The hour is claimed in the database, so of every server process sweeping at once only one warns:
 * the claim matches only when the last warning is older than an hour, and a first claim made twice
 * loses on the unique id.
 */
async function claimHour(at: number) {
  try {
    const claimed = await storageAlerts().updateOne(
      { _id: 'usage', at: { $lte: new Date(at - ALERT_EVERY_MS) } },
      { $set: { at: new Date(at) } },
      { upsert: true },
    )

    return claimed.modifiedCount + claimed.upsertedCount === 1
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return false
    throw error
  }
}

/** Warns the operator, at most once an hour across every server, when their places hold more than they set. */
export async function warnPastAlert(alertBytes: number | null, at = Date.now()) {
  if (alertBytes === null) return false
  const [total] = await storageUsage()
    .aggregate<{ bytes: number }>([{ $group: { _id: null, bytes: { $sum: '$bytes' } } }])
    .toArray()

  if ((total?.bytes ?? 0) < alertBytes || !(await claimHour(at))) return false
  logEvent('warn', 'mexerica.bot_storage.usage_alert', { bytes: total!.bytes, alertBytes })

  return true
}
