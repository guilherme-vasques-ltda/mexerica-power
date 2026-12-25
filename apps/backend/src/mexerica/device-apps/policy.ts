// Which device app operations a bot may run, and when it must ask with a card (MEP-194). The
// person's decision of 05/12: reading needs read access; creating needs write access and no
// card; editing, completing and deleting ask each time; the location asks each time.
import type { DeviceAppId, DeviceAppOffer } from './types'

export type OperationKind = 'read' | 'create' | 'change' | 'location'

/**
 * The apps this server reaches end to end. Each one joins this list only in the change that
 * makes it work on a device, so turning the flag on never offers an app that does nothing.
 */
export const READY_DEVICE_APPS: readonly DeviceAppOffer[] = [
  { app: 'calendar', platforms: ['macos', 'ios'], write: true },
  { app: 'reminders', platforms: ['macos', 'ios'], write: true },
  { app: 'contacts', platforms: ['macos', 'ios'], write: false },
  { app: 'notes', platforms: ['macos'], write: true },
  { app: 'location', platforms: ['ios'], write: false },
  { app: 'health', platforms: ['ios'], write: false },
]

/** Every operation of protocol version 1, by app. Anything else is refused before any device. */
export const DEVICE_APP_OPERATIONS: Record<DeviceAppId, Readonly<Record<string, OperationKind>>> = {
  calendar: {
    status: 'read',
    list_calendars: 'read',
    list_events: 'read',
    create_event: 'create',
    update_event: 'change',
    delete_event: 'change',
  },
  reminders: {
    status: 'read',
    list_lists: 'read',
    list_reminders: 'read',
    create_reminder: 'create',
    update_reminder: 'change',
    delete_reminder: 'change',
  },
  contacts: { status: 'read', search_contacts: 'read' },
  notes: {
    status: 'read',
    search_notes: 'read',
    read_note: 'read',
    create_note: 'create',
  },
  location: { status: 'read', current_location: 'location' },
  health: { status: 'read', daily_summary: 'read' },
}

/** What the person allowed one bot on one device for one app. No grant means no access. */
export type DeviceAppAccess = 'read' | 'readWrite'

export type AccessDecision =
  | { decision: 'allow' }
  | { decision: 'card' }
  | { decision: 'deny'; reason: 'no_grant' | 'read_only' }

export function operationKind(app: DeviceAppId, operation: string): OperationKind | null {
  return Object.hasOwn(DEVICE_APP_OPERATIONS[app], operation)
    ? (DEVICE_APP_OPERATIONS[app][operation] ?? null)
    : null
}

export function decideAccess(kind: OperationKind, access: DeviceAppAccess | null): AccessDecision {
  if (!access) return { decision: 'deny', reason: 'no_grant' }
  if (kind === 'read') return { decision: 'allow' }
  if (kind === 'location') return { decision: 'card' }
  if (access !== 'readWrite') return { decision: 'deny', reason: 'read_only' }

  return kind === 'create' ? { decision: 'allow' } : { decision: 'card' }
}
