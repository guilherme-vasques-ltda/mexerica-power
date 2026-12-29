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
    mexericaMaintenanceReady: (deviceId: string, scan: number) =>
      ipcRenderer.invoke('mexerica:maintenanceReady', deviceId, scan),
    mexericaMaintenanceClean: (teamId: string, deviceId: string, scan: number, ids: string[]) =>
      ipcRenderer.invoke('mexerica:maintenanceClean', teamId, deviceId, scan, ids),
  }
}
