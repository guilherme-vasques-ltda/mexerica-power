// What an iPhone's app says it can do when it registers (MEP-194): the operations it runs, and
// markers for how it runs them that a server from before them reads as no app and ignores.
import { DEVICE_APP_OPERATIONS } from './policy'

import type { DeviceAppId } from './types'

/** The apps an iPhone answers in version 1: Notes stays on the Mac. */
export const IPHONE_APPS: readonly DeviceAppId[] = [
  'calendar',
  'reminders',
  'contacts',
  'location',
  'health',
]

const seals = (announced: Record<string, unknown>, app: DeviceAppId): boolean =>
  Array.isArray(announced.sealed) && announced.sealed.includes(app)

/**
 * The `app.op` pairs an iPhone may announce, in a stable order. Health counts only from an app that
 * seals its answer, so an install that lists it always does.
 */
export function iphoneOperations(announced: Record<string, unknown>): string[] {
  return IPHONE_APPS.flatMap((app) => {
    const ops = announced[app]

    if (!Array.isArray(ops) || (app === 'health' && !seals(announced, app))) return []

    return Object.keys(DEVICE_APP_OPERATIONS[app])
      .filter((op) => ops.includes(op))
      .map((op) => `${app}.${op}`)
  })
}

/**
 * How an app that keeps each write's idempotency key says so: `writes: ["keyed"]` among its
 * operations, where a server from before the keys reads no app and ignores it.
 */
export function keepsWriteKeys(announced: Record<string, unknown>): boolean {
  const writes = announced.writes

  return Array.isArray(writes) && writes.includes('keyed')
}

/**
 * How an app that seals the location's answer to the call's own key says so: `sealed: ["location"]`
 * among its operations, which a server from before it ignores. An app without it would answer in
 * the clear, so it is never asked for the location.
 */
export function sealsLocation(announced: Record<string, unknown>): boolean {
  return seals(announced, 'location')
}
