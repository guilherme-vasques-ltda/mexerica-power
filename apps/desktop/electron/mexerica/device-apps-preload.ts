import { ipcRenderer } from 'electron'

/** The calendars and lists on this Mac Bots may write to, for the Device apps screen. */
export const deviceAppsPreloadApi = {
  mexericaDeviceAppsDestinations: (app: string) =>
    ipcRenderer.invoke('agent:mexericaDeviceAppsDestinations', app),
  mexericaDeviceAppsRelease: (app: string, targets: string[], on: boolean) =>
    ipcRenderer.invoke('agent:mexericaDeviceAppsRelease', app, targets, on),
}
