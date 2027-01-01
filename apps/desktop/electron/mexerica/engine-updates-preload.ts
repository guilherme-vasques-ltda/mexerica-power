import { ipcRenderer } from 'electron'

import type { EngineUpdatesWindowApi } from '../../src/mexerica/engine-updates/contract'

/** The engine updates on the Updates screen: the state is pushed on every change. */
export const engineUpdatesPreloadApi: EngineUpdatesWindowApi = {
  mexericaEngineUpdates: () => ipcRenderer.invoke('mexerica:engineUpdates'),
  mexericaEngineUpdatesEnable: (enabled) =>
    ipcRenderer.invoke('mexerica:engineUpdatesEnable', enabled),
  mexericaEngineUpdatesScan: () => ipcRenderer.invoke('mexerica:engineUpdatesScan'),
  mexericaEngineUpdatesRetry: (provider) =>
    ipcRenderer.invoke('mexerica:engineUpdatesRetry', provider),
  mexericaOpenCodeMove: () => ipcRenderer.invoke('mexerica:openCodeMove'),
  onMexericaEngineUpdates: (cb) => {
    const handler = (_e: unknown, state: Parameters<typeof cb>[0]) => cb(state)

    ipcRenderer.on('mexerica:engineUpdates:state', handler)

    return () => ipcRenderer.off('mexerica:engineUpdates:state', handler)
  },
}
