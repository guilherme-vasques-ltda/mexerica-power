import { ipcRenderer } from 'electron'

import type { BergaOperation } from '../../src/mexerica/berga/contract'

export const botConnectorsPreloadApi = {
  mexericaBotBridge: (id: string, op: unknown) => ipcRenderer.invoke('mexerica:botBridge', id, op),
  mexericaOpenBotSetup: (provider: string) => ipcRenderer.invoke('mexerica:openBotSetup', provider),
  mexericaBerga: (teamId: string, op: BergaOperation) =>
    ipcRenderer.invoke('mexerica:berga', teamId, op),
}
