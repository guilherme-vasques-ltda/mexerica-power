import { ipcRenderer } from 'electron'

import type {
  PanelAction,
  PanelView,
  ShowOnScreenWindowApi,
} from '../../shared/mexerica/show-on-screen.ts'

export const showOnScreenApi: Required<ShowOnScreenWindowApi> = {
  showOnScreenGetState: () => ipcRenderer.invoke('show-on-screen:get-state'),
  showOnScreenConfigure: (patch) => ipcRenderer.invoke('show-on-screen:configure', patch),
  showOnScreenSelect: () => ipcRenderer.invoke('show-on-screen:select'),
  showOnScreenCancelSelect: () => ipcRenderer.invoke('show-on-screen:cancel-select'),
  showOnScreenPanel: (view: PanelView | null) => ipcRenderer.invoke('show-on-screen:panel', view),
  showOnScreenSave: (bytes) => ipcRenderer.invoke('show-on-screen:save', bytes),
  showOnScreenDiscard: (path) => ipcRenderer.invoke('show-on-screen:discard', path),
  showOnScreenRaise: () => ipcRenderer.invoke('show-on-screen:raise'),
  showOnScreenAllowScreen: () => ipcRenderer.invoke('show-on-screen:allow-screen'),
  onShowOnScreenTriggered: (listener) => {
    const handler = (_event: unknown, press: { meeting: boolean }) => listener(press)

    ipcRenderer.on('show-on-screen:triggered', handler)

    return () => ipcRenderer.removeListener('show-on-screen:triggered', handler)
  },
  onShowOnScreenAction: (listener) => {
    const handler = (_event: unknown, action: PanelAction) => listener(action)

    ipcRenderer.on('show-on-screen:action', handler)

    return () => ipcRenderer.removeListener('show-on-screen:action', handler)
  },
}
