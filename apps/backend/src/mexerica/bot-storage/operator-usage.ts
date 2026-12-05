import { logEvent } from '@/lib/observability'

import { settle } from './quota'
import { storageSpaces, storageUsage } from './store'

import type { StorageFile } from './types'

/** Lets the hold of an upload that never came go back to its payer. */
export async function releaseHold(file: StorageFile) {
  const space = await storageSpaces().findOne({ _id: file.spaceId })

  if (space) await settle(space.payerUserId, file, false, new Date())
}

const ALERT_EVERY_MS = 60 * 60 * 1000
let lastAlert = 0

/** Warns the operator, at most once an hour, when their places hold more than they set. */
export async function warnPastAlert(alertBytes: number | null, at = Date.now()) {
  if (alertBytes === null || at - lastAlert < ALERT_EVERY_MS) return false
  const [total] = await storageUsage()
    .aggregate<{ bytes: number }>([{ $group: { _id: null, bytes: { $sum: '$bytes' } } }])
    .toArray()

  if ((total?.bytes ?? 0) < alertBytes) return false
  lastAlert = at
  logEvent('warn', 'mexerica.bot_storage.usage_alert', { bytes: total!.bytes, alertBytes })

  return true
}
