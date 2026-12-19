// Private conversations (MEP-396): opening a room for the Bot computer's
// vault device. The host is resolved again at the moment of creation and
// the room key is wrapped for exactly that host, only when it is this
// device, the pinned host with the pinned key, or the very device and key
// the person was shown and confirmed. Anything else creates nothing and
// pins nothing.
import { hostIsThisDevice, hostPinDecision, pinRoom } from './private-room-devices.ts'
import { fail } from './private-room-failure.ts'

import type { ConfirmedHost, HostDevice, HostPins } from './private-room-devices.ts'

export type StartRoomDeps = {
  resolveHost: () => Promise<HostDevice>
  loadPins: () => Promise<HostPins>
  savePins: (pins: HostPins) => Promise<void>
  /** Wraps the room key for this host and creates the room on the server. */
  create: (host: HostDevice) => Promise<{ roomId: string }>
}

export const hostChanged = () =>
  fail(
    'private_host_changed',
    'The Bot computer vault device is not the one you confirmed. Private conversations are blocked.',
  )

/** What the pins say, where this computer itself hosting the Bot needs no pin at all. */
export function decide(pins: HostPins, host: HostDevice, confirmed?: ConfirmedHost) {
  return hostIsThisDevice(host) ? 'ok' : hostPinDecision(pins, host, confirmed)
}

/** The confirmation the renderer sent: only a device id and fingerprint pair counts. */
export function asConfirmed(value: unknown): ConfirmedHost | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { deviceId, fingerprint } = value as Record<string, unknown>

  return typeof deviceId === 'string' && typeof fingerprint === 'string'
    ? { deviceId, fingerprint }
    : undefined
}

export async function startRoom(deps: StartRoomDeps, confirmed: unknown) {
  const host = await deps.resolveHost()
  const pins = await deps.loadPins().catch(() => ({}))
  const decision = decide(pins, host, asConfirmed(confirmed))

  if (decision === 'blocked') throw hostChanged()
  if (decision === 'needs-confirmation')
    throw fail(
      'private_needs_confirmation',
      'Confirm the Bot computer security code before starting.',
    )

  const { roomId } = await deps.create(host)

  if (!hostIsThisDevice(host)) await deps.savePins(pinRoom(pins, host, roomId))

  return { room: roomId }
}
