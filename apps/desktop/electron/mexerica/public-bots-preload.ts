import { ipcRenderer } from 'electron'

import type { PublicBotsWindowApi } from '../../shared/mexerica/public-bots'

export const publicBotsPreloadApi: PublicBotsWindowApi = {
  mexericaPublicBotsAvailable: () => ipcRenderer.invoke('mexerica:publicBotsAvailable'),
}
