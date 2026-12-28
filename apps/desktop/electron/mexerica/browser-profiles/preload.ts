import { ipcRenderer } from 'electron'
import type { BrowserProfilesApi } from '../../../shared/mexerica/browser-profiles'
export const profilesApi: BrowserProfilesApi = {
  browserLive: (request) => ipcRenderer.invoke('browser:live', request),
  browserProfile: (request) => ipcRenderer.invoke('browser:profile', request),
  onBrowserLiveChanged: (listener) => {
    const changed = () => listener()

    ipcRenderer.on('browser:changed', changed)

    return () => ipcRenderer.off('browser:changed', changed)
  },
}
