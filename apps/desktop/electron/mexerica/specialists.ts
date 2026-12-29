import {
  analyzeSpace,
  readMaintenance,
  readMaintenanceOffer,
  setMaintenance,
} from '../../shared/mexerica/specialists.ts'
import { getDeviceIdentity } from '../main/device-controller.ts'
import { analyzeDisk } from '../main/mexerica/disk-space/index.ts'

import { cleanupChannels } from './specialists-cleanup.ts'
import { request } from './json-request.ts'

/** The Maintenance Bot's IPC channels, spread into the app's (main-channels.ts). */
export const specialistChannels = {
  'mexerica:maintenanceOffer': () => readMaintenanceOffer(request),
  'mexerica:maintenance': (_e: unknown, teamId: string) => readMaintenance(request, teamId),
  'mexerica:maintenanceSet': (_e: unknown, teamId: string, on: boolean) =>
    setMaintenance(request, teamId, on),
  'mexerica:maintenanceAnalyze': (_e: unknown, teamId: string, deviceId: string, scan?: number) =>
    analyzeSpace(request, teamId, deviceId, scan),
  // Answered by this computer alone, about itself: the names go to its own window and nowhere else.
  'mexerica:maintenanceFolders': (_e: unknown, deviceId: string, scan: number) =>
    getDeviceIdentity().deviceId === deviceId ? analyzeDisk.unsentFolders(scan) : {},
  ...cleanupChannels,
}
