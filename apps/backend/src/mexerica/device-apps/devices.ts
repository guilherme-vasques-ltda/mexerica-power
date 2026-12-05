// Which of a person's devices can host device apps: only their own computer signed in as them.
// A Box, a computer joined with a token or another person's device never can. The iPhone joins
// in its own change, through its own registration.
import { listAgentDevicesForUser } from '@/lib/agent/devices/store'

import type { DeviceAppPlatform } from './types'
import type { AgentDevice } from '@/lib/agent/devices/store'

export type DeviceAppHost = { deviceId: string; label: string; platform: DeviceAppPlatform }

export function deviceAppPlatform(
  device: Pick<AgentDevice, 'platform' | 'box' | 'credentialHash'>,
): DeviceAppPlatform | null {
  if (device.box || device.credentialHash) return null

  return device.platform === 'darwin' ? 'macos' : null
}

export async function deviceAppHosts(
  userId: string,
  list: (userId: string) => Promise<AgentDevice[]> = listAgentDevicesForUser,
): Promise<DeviceAppHost[]> {
  return (await list(userId)).flatMap((device) => {
    const platform = device.userId === userId ? deviceAppPlatform(device) : null

    return platform ? [{ deviceId: device.deviceId, label: device.label, platform }] : []
  })
}
