// The vault devices a private room is wrapped for (MEP-396, contract v2):
// read from GET /vault/devices like the rest of the app reads the vault.
import type { WrapTarget } from './private-room.ts'

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

function deviceList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw

  const devices = record(raw).devices

  return Array.isArray(devices) ? devices : []
}

export type VaultDeviceInfo = {
  deviceId: string
  publicKey: string
  state: string
  computerDeviceId?: string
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
        publicKey,
        state: typeof device.state === 'string' ? device.state : 'enrolled',
        ...(typeof computer.deviceId === 'string' ? { computerDeviceId: computer.deviceId } : {}),
      })
  }

  return devices
}

// The bot computer's vault device: the enrolled one linked to that computer
// when determinable, else the first enrolled device that is not this one.
// GET /vault/devices does not expose the computer link today, so the fallback
// runs in practice; the preference stands for when it does.
export function pickHostVaultDevice(
  devices: VaultDeviceInfo[],
  mineId: string,
  computerDeviceId?: string,
): WrapTarget | null {
  const enrolled = devices.filter((d) => d.state === 'enrolled' && d.deviceId !== mineId)
  const linked = computerDeviceId
    ? enrolled.find((d) => d.computerDeviceId === computerDeviceId)
    : undefined
  const host = linked ?? enrolled[0]

  return host ? { deviceId: host.deviceId, publicKey: host.publicKey } : null
}
