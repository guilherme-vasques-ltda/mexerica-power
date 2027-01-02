// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { PluginOp } from '../../src/mexerica/plugins/contract'

export const pluginsPreloadApi = {
  mexericaPlugins: (teamId: string, op: PluginOp) =>
    ipcRenderer.invoke('mexerica:plugins', teamId, op),
  mexericaPluginCatalog: (teamId: string) => ipcRenderer.invoke('mexerica:plugin-catalog', teamId),
}
