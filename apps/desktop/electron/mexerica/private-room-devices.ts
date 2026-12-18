// The vault devices a private room is wrapped for (MEP-396, contract v2):
// read from GET /vault/devices like the rest of the app reads the vault.
// The host device is never picked silently: it is the enrolled device the
// vault links to the Bot computer (computer.userId + computer.deviceId), the
// same check the server makes before it creates a room. When the Bot runs on
// this very computer that device is this one, and nobody else holds the key.
// For another computer the caller shows its fingerprint, asks for
// confirmation the first time and pins per host, recording each room it
// hosted (private-room-host-pin.ts). One pinned host for every room: a
// different host deviceId blocks instead of asking (captain's rule, all clients).
import { fingerprint } from '../vault/crypto.ts'

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

function deviceList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw

  const devices = record(raw).devices

  return Array.isArray(devices) ? devices : []
}

export type VaultDeviceInfo = {
  deviceId: string
  name: string
  publicKey: string
  state: string
  computerDeviceId?: string
  computerUserId?: string
}

/** GET /vault/devices, read the way vault.ts reads it elsewhere in the app. */
export function parseVaultDevices(raw: unknown): VaultDeviceInfo[] {
  const devices: VaultDeviceInfo[] = []

  for (const item of deviceList(raw)) {
    const device = record(item)
    const deviceId = device.deviceId ?? device.id
    const publicKey = device.publicKey
    const computer = record(device.computerLink ?? device.computer)

    if (
      typeof deviceId === 'string' &&
      deviceId &&
      typeof publicKey === 'string' &&
      Buffer.from(publicKey, 'base64').length === 32
    )
      devices.push({
        deviceId,
        // No name is shown as a plain one by the app; an id never is.
        name: typeof device.name === 'string' ? device.name.trim() : '',
        publicKey,
        state: typeof device.state === 'string' ? device.state : 'enrolled',
        ...(typeof computer.deviceId === 'string' ? { computerDeviceId: computer.deviceId } : {}),
        ...(typeof computer.userId === 'string' ? { computerUserId: computer.userId } : {}),
      })
  }

  return devices
}

export type HostDevice = {
  deviceId: string
  name: string
  /** Shown to the person to compare with the Bot computer's screen. */
  fingerprint: string
  publicKey: string
  /** This device itself (the Bot runs on this computer), or another linked computer. */
  via: 'this-device' | 'computer-link'
}

const asHost = (device: VaultDeviceInfo, via: HostDevice['via']): HostDevice => ({
  deviceId: device.deviceId,
  name: device.name,
  fingerprint: fingerprint(Buffer.from(device.publicKey, 'base64')),
  publicKey: device.publicKey,
  via,
})

/**
 * The Bot computer's vault device, or null (blocked, never a silent guess):
 * the one enrolled device linked to that computer (deviceId + owner), this
 * one included. An enrolled device with no link, or a Bot with no computer,
 * never hosts: the server refuses such a room, and a look-alike is no host.
 */
export function resolveHostDevice(
  devices: VaultDeviceInfo[],
  mineId: string,
  botComputer?: { deviceId: string; userId: string },
): HostDevice | null {
  if (!botComputer) return null
  const linked = devices.filter(
    (d) =>
      d.state === 'enrolled' &&
      d.computerDeviceId === botComputer.deviceId &&
      d.computerUserId === botComputer.userId,
  )

  if (linked.length !== 1) return null
  const [host] = linked

  return asHost(host, host.deviceId === mineId ? 'this-device' : 'computer-link')
}

/** This computer hosts the Bot: its own key opens the room, so there is no one else to trust. */
export const hostIsThisDevice = (host: HostDevice) => host.via === 'this-device'

export type HostPinRecord = { fingerprint: string; roomIds: string[] }
export type HostPins = Record<string, HostPinRecord>

/**
 * Stored pins read back, old shape included: the pre-room pin was a single
 * {deviceId, fingerprint} for the whole vault; it migrates to that host's
 * record with no rooms yet (a confirmed host from before, never deleted).
 */
export function migrateHostPins(raw: unknown): HostPins {
  const body = record(raw)
  const hosts = record(body.hosts)
  const pins: HostPins = {}

  for (const [deviceId, value] of Object.entries(hosts)) {
    const entry = record(value)

    if (typeof entry.fingerprint === 'string')
      pins[deviceId] = {
        fingerprint: entry.fingerprint,
        roomIds: Array.isArray(entry.roomIds)
          ? entry.roomIds.filter((room): room is string => typeof room === 'string')
          : [],
      }
  }
  if (Object.keys(pins).length) return pins
  if (typeof body.deviceId === 'string' && typeof body.fingerprint === 'string')
    return { [body.deviceId]: { fingerprint: body.fingerprint, roomIds: [] } }

  return {}
}

/** The host the person was shown and confirmed: its device and key fingerprint. */
export type ConfirmedHost = { deviceId: string; fingerprint: string }

/**
 * What the pins say about this host. One host device for all rooms: with
 * any pin already recorded, a different deviceId blocks (no confirmation,
 * no re-pin — a second Bot computer is a later, explicit action), and the
 * pinned host with a changed fingerprint blocks too. With no pin at all,
 * the first use asks for confirmation, and the confirmation is the device
 * and fingerprint the person was shown: it counts only for that very
 * device and key, so a key swapped in between asks again.
 */
export function hostPinDecision(
  pins: HostPins,
  host: HostDevice,
  confirmed?: ConfirmedHost,
): 'ok' | 'needs-confirmation' | 'blocked' {
  const pinnedIds = Object.keys(pins)

  if (!pinnedIds.length)
    return confirmed?.deviceId === host.deviceId && confirmed.fingerprint === host.fingerprint
      ? 'ok'
      : 'needs-confirmation'

  const pin = pins[host.deviceId]

  if (!pin) return 'blocked'

  return pin.fingerprint === host.fingerprint ? 'ok' : 'blocked'
}

/** Records that this host is pinned and hosted this room. */
export function pinRoom(pins: HostPins, host: HostDevice, roomId: string): HostPins {
  const existing = pins[host.deviceId]

  return {
    ...pins,
    [host.deviceId]: {
      fingerprint: host.fingerprint,
      roomIds: existing ? [...existing.roomIds, roomId] : [roomId],
    },
  }
}
