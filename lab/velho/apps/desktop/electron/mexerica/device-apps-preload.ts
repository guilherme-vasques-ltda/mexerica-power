import { ipcRenderer } from 'electron'

/** For the Device apps screen: another own Mac's permissions, and where Bots may write on this one. */
export const deviceAppsPreloadApi = {
  mexericaDeviceAppsStatus: (teamId: string, userId: string, deviceId: string) =>
    ipcRenderer.invoke('agent:mexericaDeviceAppsStatus', teamId, userId, deviceId),
  mexericaDeviceAppsDestinations: (app: string) =>
    ipcRenderer.invoke('agent:mexericaDeviceAppsDestinations', app),
  mexericaDeviceAppsRelease: (app: string, targets: string[], on: boolean) =>
    ipcRenderer.invoke('agent:mexericaDeviceAppsRelease', app, targets, on),
}
