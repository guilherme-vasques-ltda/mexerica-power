import { ipcRenderer } from 'electron'

/** The Maintenance Bot calls of the window API. */
export function specialistsPreloadApi() {
  return {
    mexericaMaintenanceOffer: () => ipcRenderer.invoke('mexerica:maintenanceOffer'),
    mexericaMaintenance: (teamId: string) => ipcRenderer.invoke('mexerica:maintenance', teamId),
    mexericaMaintenanceSet: (teamId: string, on: boolean) =>
      ipcRenderer.invoke('mexerica:maintenanceSet', teamId, on),
    mexericaMaintenanceAnalyze: (teamId: string, deviceId: string, scan?: number) =>
      ipcRenderer.invoke('mexerica:maintenanceAnalyze', teamId, deviceId, scan),
    mexericaMaintenanceFolders: (deviceId: string, scan: number) =>
      ipcRenderer.invoke('mexerica:maintenanceFolders', deviceId, scan),
  }
}
