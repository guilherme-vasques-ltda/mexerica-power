// What one of the person's own Macs says macOS allows for each app (MEP-1980), read live from that
// Mac for the Device apps screen. Only the state of each permission comes back, never what the apps
// hold, and nothing here changes a permission: macOS asks on the Mac itself.
import { askMacStatus } from './mac-transport'

import type { DeviceAppResult } from './transport'
import type { DeviceAppId, DeviceAppOffer } from './types'

const SYSTEM_STATUSES = [
  'authorized',
  'write_only',
  'denied',
  'restricted',
  'not_determined',
  'unsupported',
] as const

/** How the Mac's own refusal starts when its macOS is from before device apps. */
const MAC_TOO_OLD = 'device apps '

export type DeviceSystemStatus = (typeof SYSTEM_STATUSES)[number]

/**
 * `unsupported` is the Mac's own answer that it hosts no device app; `unknown` is any other time
 * it did not tell, such as an older Desktop, so nobody reads silence as "no app" or "not allowed".
 */
export type DeviceStatus =
  | { state: 'ready'; apps: Partial<Record<DeviceAppId, DeviceSystemStatus>> }
  | { state: 'offline' | 'unsupported' | 'unknown' }

const isStatus = (value: unknown): value is DeviceSystemStatus =>
  (SYSTEM_STATUSES as readonly unknown[]).includes(value)

export function deviceStatusOf(
  result: DeviceAppResult | null,
  ready: readonly DeviceAppOffer[],
): DeviceStatus {
  if (!result) return { state: 'offline' }
  if (!result.ok)
    return {
      state:
        result.error.code === 'unsupported' && result.error.message.startsWith(MAC_TOO_OLD)
          ? 'unsupported'
          : 'unknown',
    }
  const said = (result.data as { apps?: unknown } | null)?.apps

  if (!said || typeof said !== 'object' || Array.isArray(said)) return { state: 'unknown' }
  const apps: Partial<Record<DeviceAppId, DeviceSystemStatus>> = {}

  for (const { app, platforms } of ready) {
    const status = (said as Record<string, unknown>)[app]

    if (platforms.includes('macos') && isStatus(status)) apps[app] = status
  }

  return { state: 'ready', apps }
}

export const readDeviceStatus = async (
  target: Parameters<typeof askMacStatus>[0],
  still: Parameters<typeof askMacStatus>[1],
  ready: readonly DeviceAppOffer[],
): Promise<DeviceStatus> => deviceStatusOf(await askMacStatus(target, still), ready)
