import { ipcRenderer } from 'electron'

/** The reserved Bots calls of the window API. */
export function reservedBotsPreloadApi() {
  return {
    mexericaReservedOffer: () => ipcRenderer.invoke('mexerica:reservedOffer'),
    mexericaReservedRead: (teamId: string, botId: string) =>
      ipcRenderer.invoke('mexerica:reservedRead', teamId, botId),
    mexericaReservedSet: (teamId: string, botId: string, release: boolean) =>
      ipcRenderer.invoke('mexerica:reservedSet', teamId, botId, release),
    mexericaReservedArchived: (teamId: string) =>
      ipcRenderer.invoke('mexerica:reservedArchived', teamId),
    mexericaOincognitoPreview: (teamId: string, locale: string) =>
      ipcRenderer.invoke('mexerica:oincognitoPreview', teamId, locale),
    mexericaOincognitoCreate: (teamId: string, locale: string) =>
      ipcRenderer.invoke('mexerica:oincognitoCreate', teamId, locale),
  }
}
