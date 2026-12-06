// How one call reaches a device and its single answer comes back (protocol v1, see the plan's
// protocolo.md). The Mac answers through its tunnel (mac-transport.ts), the iPhone through pending
// calls (iphone-transport.ts); any other platform answers `unsupported`.
import type { LiveTurn } from './live-turn'
import type { DeviceAppId, DeviceAppPlatform } from './types'

export type DeviceAppCall = {
  id: string
  session: string
  turn: string
  app: DeviceAppId
  op: string
  args: Record<string, unknown>
  /** For the location only: the key of this call its answer is sealed to (seal.ts). */
  seal?: string
}

export type DeviceAppErrorCode =
  | 'invalid'
  | 'unsupported'
  | 'not_authorized'
  | 'not_found'
  | 'conflict'
  | 'read_only'
  | 'busy'
  | 'failed'
  | 'device_offline'
  | 'timeout'
  | 'unconfirmed'

export type DeviceAppResult =
  { ok: true; data: unknown } | { ok: false; error: { code: DeviceAppErrorCode; message: string } }

/** A device app result that refuses or fails, with the message the bot reads. */
export const refusal = (code: DeviceAppErrorCode, message: string): DeviceAppResult => ({
  ok: false,
  error: { code, message },
})

/** Why a device's answer was not used: the turn, team or grant ended while it was on its way. */
export const ENDED =
  'This turn, the person’s team or the permission ended meanwhile, so the device’s answer was not used.'

/** The turn, team or grant ended before the call reached the device, so nothing ran there. */
export const ENDED_UNSENT = refusal(
  'failed',
  'This turn, the person’s team or the permission ended before the call reached the device. Nothing was read or changed.',
)

export type DeviceAppTarget = {
  userId: string
  teamId: string
  deviceId: string
  platform: DeviceAppPlatform
  /** The person's turn the call is sent from. */
  turn: LiveTurn
}

/** Whether the turn, the person's team and the grant still hold; asked again while waiting. */
export type DeviceAppStillValid = () => Promise<boolean>

export type DeviceAppsTransport = {
  call: (
    target: DeviceAppTarget,
    call: DeviceAppCall,
    still?: DeviceAppStillValid,
  ) => Promise<DeviceAppResult>
}

export const unavailableTransport: DeviceAppsTransport = {
  call: () =>
    Promise.resolve({
      ok: false,
      error: { code: 'unsupported', message: 'This device does not answer device apps yet.' },
    }),
}

/** Each call goes the way its device's platform answers; a platform without one is unsupported. */
export function platformTransport(
  by: Partial<Record<DeviceAppPlatform, DeviceAppsTransport>>,
): DeviceAppsTransport {
  return {
    call: (target, call, still) =>
      (by[target.platform] ?? unavailableTransport).call(target, call, still),
  }
}

const CODES: readonly DeviceAppErrorCode[] = [
  'invalid',
  'unsupported',
  'not_authorized',
  'not_found',
  'conflict',
  'read_only',
  'busy',
  'failed',
  'unconfirmed',
]

const bodyOf = (frame: unknown) =>
  frame && typeof frame === 'object' ? (frame as Record<string, unknown>) : {}

/** Whether a frame is the result of version 1 for this call, the only one that answers it. */
export function isDeviceAppResult(frame: unknown, id: string): boolean {
  const body = bodyOf(frame)

  return body.t === 'result' && body.v === 1 && body.id === id
}

/** Reads a device's result frame for one call; anything else is a failure, never data. */
export function parseDeviceAppResult(frame: unknown, id: string): DeviceAppResult {
  const body = bodyOf(frame)

  if (!isDeviceAppResult(body, id))
    return { ok: false, error: { code: 'failed', message: 'The device answered something else.' } }
  if (body.ok === true) return { ok: true, data: body.data ?? null }
  const error =
    body.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : {}
  const code = CODES.find((known) => known === error.code) ?? 'failed'
  const message =
    typeof error.message === 'string' ? error.message.slice(0, 300) : 'The device refused.'

  return { ok: false, error: { code, message } }
}
