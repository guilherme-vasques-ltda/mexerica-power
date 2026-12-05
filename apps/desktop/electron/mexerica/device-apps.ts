import {
  NO_DEVICE_APPS,
  parseDeviceAppsCapabilities,
} from '../../src/mexerica/device-apps/contract.ts'
import { callJson } from '../agent/http.ts'

import type { DeviceAppsCapabilities } from '../../src/mexerica/device-apps/contract.ts'

/** What the server announces; an old server (404), or any failure, offers no device app. */
export async function readDeviceAppsCapabilities(): Promise<DeviceAppsCapabilities> {
  try {
    return parseDeviceAppsCapabilities(
      await callJson('GET', '/agent/mexerica-device-apps/capabilities'),
    )
  } catch {
    return NO_DEVICE_APPS
  }
}

/** The device apps IPC channels, spread into the app's (main.ts). */
export const deviceAppsChannels = {
  'agent:mexericaDeviceAppsCapabilities': () => readDeviceAppsCapabilities(),
}
