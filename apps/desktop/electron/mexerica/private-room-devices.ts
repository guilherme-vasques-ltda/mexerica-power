// The vault devices a private room is wrapped for (MEP-396, contract v2):
// read from GET /vault/devices like the rest of the app reads the vault.
// The host device is never picked silently: either the enrolled device
// linked to the Bot computer (computer.userId + computer.deviceId), or —
// when that link is not determinable on this screen — exactly one other
// enrolled device (the CLI rule). The caller shows its fingerprint, asks
// for confirmation the first time and pins it (private-room-host-pin.ts).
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
    const computer = record(device.computer)

    if (
      typeof deviceId === 'string' &&
      deviceId &&
      typeof publicKey === 'string' &&
      Buffer.from(publicKey, 'base64').length === 32
    )
      devices.push({
        deviceId,
        name: typeof device.name === 'string' && device.name ? device.name : deviceId,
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
  via: 'computer-link' | 'only-enrolled'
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
 * the enrolled device linked to that computer (deviceId + owner) when the
 * link is determinable; else, only if the vault has exactly one other
 * enrolled device. If links are exposed but none matches this computer,
 * null too — a look-alike enrolled device is not the host.
 */
export function resolveHostDevice(
  devices: VaultDeviceInfo[],
  mineId: string,
  botComputer?: { deviceId: string; userId: string },
): HostDevice | null {
  const others = devices.filter((d) => d.state === 'enrolled' && d.deviceId !== mineId)

  if (botComputer) {
    const linked = others.find(
      (d) => d.computerDeviceId === botComputer.deviceId && d.computerUserId === botComputer.userId,
    )

    if (linked) return asHost(linked, 'computer-link')
    if (others.some((d) => d.computerDeviceId !== undefined)) return null
  }

  return others.length === 1 ? asHost(others[0], 'only-enrolled') : null
}

export type HostPin = { deviceId: string; fingerprint: string }

/** What the pin says about this host: proceed, ask first, or block (it changed). */
export function hostPinDecision(
  pin: HostPin | null,
  host: HostDevice,
  confirmed: boolean,
): 'ok' | 'needs-confirmation' | 'blocked' {
  if (!pin) return confirmed ? 'ok' : 'needs-confirmation'

  return pin.deviceId === host.deviceId && pin.fingerprint === host.fingerprint ? 'ok' : 'blocked'
}
