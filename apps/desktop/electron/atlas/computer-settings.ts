import { call } from './client.ts'

/** Turns a computer's automatic updates on or off; whoever manages it may. */
export function setDeviceAutoInstall(deviceId: string, teamId: string, enabled: boolean) {
  const path = `/teams/${encodeURIComponent(teamId)}/computers/${encodeURIComponent(deviceId)}`

  return call<{ enabled: boolean }>('PUT', `${path}/auto-install`, { enabled }, { retry: false })
}

export type ComputerAccessSwitches = { screen: boolean; apps: boolean; terminal: boolean }

/** Turns a computer's standing agent access on or off; whoever manages it may (MEP-393). */
export function setDeviceComputerAccess(
  deviceId: string,
  teamId: string,
  access: Partial<ComputerAccessSwitches>,
) {
  const path = `/teams/${encodeURIComponent(teamId)}/computers/${encodeURIComponent(deviceId)}`

  return call<ComputerAccessSwitches>('PUT', `${path}/computer-access`, access, { retry: false })
}
