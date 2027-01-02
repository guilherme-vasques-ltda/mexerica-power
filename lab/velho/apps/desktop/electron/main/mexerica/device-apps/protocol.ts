// The device-apps protocol a backend stream carries: one `call` frame in, one `result` out, in v1;
// a backend sends each write, with its idempotency key, as v2, which a Desktop from before the keys
// refuses unread, and each Notes call as v3, which a Desktop from before its Notes rules refuses
// unread. ops.ts holds the closed list of operations and fields a call is checked against.

export const PROTOCOL_VERSION = 1
export const WRITE_VERSION = 2
export const NOTES_VERSION = 3
export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 100
export const MAX_RANGE_DAYS = 92
export const MAX_TEXT = 4000

/** `storage` runs in the app itself, never in the helper: the Maintenance Bot's read-only analysis. */
export const DEVICE_APPS = [
  'calendar',
  'reminders',
  'contacts',
  'notes',
  'location',
  'storage',
] as const
export type DeviceApp = (typeof DEVICE_APPS)[number]

export const ERROR_CODES = [
  'invalid',
  'unsupported',
  'not_authorized',
  'not_found',
  'conflict',
  'read_only',
  'busy',
  'failed',
  'unconfirmed',
] as const
export type DeviceAppsErrorCode = (typeof ERROR_CODES)[number]

export type DeviceAppsResult =
  | { t: 'result'; v: 1; id: string; ok: true; data: unknown }
  | {
      t: 'result'
      v: 1
      id: string
      ok: false
      error: { code: DeviceAppsErrorCode; message: string }
    }

/** What the helper runs: `app` is `all` for `status`. */
export type HelperRequest = {
  app: DeviceApp | 'all'
  op: string
  args: Record<string, unknown>
}

export class CallError extends Error {
  readonly code: DeviceAppsErrorCode
  constructor(code: DeviceAppsErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const failure = (
  callId: string,
  code: DeviceAppsErrorCode,
  message: string,
): DeviceAppsResult => ({ t: 'result', v: 1, id: callId, ok: false, error: { code, message } })
