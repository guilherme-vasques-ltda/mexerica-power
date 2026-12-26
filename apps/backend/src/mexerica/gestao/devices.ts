// A person's registered devices by kind: computers and Boxes that joined, and phones that asked for
// notifications. Registered is not connected, so each says which it is. Never the name the person
// gave a device.
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { db } from '@/lib/db'
import { withRedis } from '@/lib/redis'

import type { PushDevice } from '@/lib/push/devices'

export type GestaoDeviceKind =
  'vps' | 'windows' | 'mac' | 'linux' | 'iphone' | 'ipad' | 'ios' | 'android' | 'other'

export type GestaoDevice = {
  kind: GestaoDeviceKind
  /** Null when this kind of device reports no connection, or it could not be read now. */
  connected: boolean | null
  /** When it last connected or renewed its registration; null when never recorded. */
  lastSeenAt: string | null
  registeredAt: string | null
}

const MAX = 200
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : null)

export function deviceKind(device: {
  platform: string
  model?: string
  box?: unknown
}): GestaoDeviceKind {
  if (device.box) return 'vps'
  if (device.platform === 'darwin' || device.platform === 'macos') return 'mac'
  if (device.platform === 'win32' || device.platform === 'windows') return 'windows'
  if (device.platform === 'linux') return 'linux'
  if (device.platform === 'android') return 'android'
  if (device.platform === 'ios')
    return /ipad/i.test(device.model ?? '')
      ? 'ipad'
      : /iphone/i.test(device.model ?? '')
        ? 'iphone'
        : 'ios'

  return 'other'
}

export async function devicesOf(userId: string): Promise<GestaoDevice[]> {
  const [joined, phones, reachable] = await Promise.all([
    agentDevices()
      .find(
        { userId },
        { projection: { deviceId: 1, platform: 1, model: 1, box: 1, lastSeenAt: 1, createdAt: 1 } },
      )
      .sort({ lastSeenAt: -1 })
      .limit(MAX)
      .toArray(),
    db()
      .collection<PushDevice>('push_devices')
      .find({ userId }, { projection: { deviceId: 1, platform: 1, createdAt: 1, updatedAt: 1 } })
      .limit(MAX)
      .toArray(),
    withRedis((client) => client.ping()),
  ])
  const known = new Set(joined.map((device) => device.deviceId))
  const presence = runtimePresenceStore()

  return [
    ...(await Promise.all(
      joined.map(async (device) => ({
        kind: deviceKind(device),
        // A failed read looks like no presence, so it only counts while the store answers.
        connected: reachable ? (await presence.get(userId, device.deviceId)) !== null : null,
        lastSeenAt: iso(device.lastSeenAt),
        registeredAt: iso(device.createdAt),
      })),
    )),
    ...phones
      .filter((phone) => !known.has(phone.deviceId))
      .map((phone) => ({
        kind: deviceKind(phone),
        connected: null,
        lastSeenAt: iso(phone.updatedAt),
        registeredAt: iso(phone.createdAt),
      })),
  ]
}
