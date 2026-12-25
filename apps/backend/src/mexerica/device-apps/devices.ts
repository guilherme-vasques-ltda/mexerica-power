// Which of a person's devices can host device apps: only their own computer signed in as them,
// and the iPhones they registered from the app. A Box, a computer joined with a token or another
// person's device never can. An iPhone is listed here only: it is never a computer or a runtime.
import { listAgentDevicesForUser } from '@/lib/agent/devices/store'

import { mongoDeviceAppInstallationStore } from './installations'

import type { DeviceAppInstallation } from './installations'
import type { DeviceAppPlatform } from './types'
import type { AgentDevice } from '@/lib/agent/devices/store'

export type DeviceAppHost = {
  deviceId: string
  label: string
  platform: DeviceAppPlatform
  /** An iPhone whose app seals the location's answer; any other device is never asked for it. */
  sealsLocation?: boolean
}

export function deviceAppPlatform(
  device: Pick<AgentDevice, 'platform' | 'box' | 'credentialHash'>,
): DeviceAppPlatform | null {
  if (device.box || device.credentialHash) return null

  return device.platform === 'darwin' ? 'macos' : null
}

export async function deviceAppHosts(
  userId: string,
  list: (userId: string) => Promise<AgentDevice[]> = listAgentDevicesForUser,
  iphones: (userId: string) => Promise<DeviceAppInstallation[]> = (id) =>
    mongoDeviceAppInstallationStore().list(id),
): Promise<DeviceAppHost[]> {
  const [devices, installs] = await Promise.all([list(userId), iphones(userId)])
  const computers = devices.flatMap((device) => {
    const platform = device.userId === userId ? deviceAppPlatform(device) : null

    return platform ? [{ deviceId: device.deviceId, label: device.label, platform }] : []
  })
  const phones = installs
    .filter((install) => install.userId === userId)
    .map((install) => ({
      deviceId: install._id,
      label: install.label,
      platform: install.platform,
      ...(install.sealsLocation === true ? { sealsLocation: true } : {}),
    }))

  return [...computers, ...phones]
}

/** The device this call is for, or what to tell the Bot when that is not clear. */
export function pickHost(
  hosts: DeviceAppHost[],
  wanted: unknown,
): { host: DeviceAppHost } | { problem: string } {
  const labels = hosts.map((h) => h.label).join(', ')

  if (hosts.length === 0) return { problem: 'No device of this person can answer this app.' }
  if (typeof wanted === 'string' && wanted !== '') {
    const host = hosts.find((h) => h.deviceId === wanted || h.label === wanted)

    return host ? { host } : { problem: `Unknown device. Known: ${labels}.` }
  }
  if (hosts.length === 1 && hosts[0]) return { host: hosts[0] }

  return { problem: `Several devices can answer; ask the person which and pass device: ${labels}.` }
}
