// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { PluginComponentsWindowApi } from '../../src/mexerica/plugins/components-contract'

/** The components on the Plugins page: the state is pushed on every change. */
export const pluginComponentsPreloadApi: PluginComponentsWindowApi = {
  mexericaComponents: () => ipcRenderer.invoke('mexerica:components'),
  mexericaComponentsCheck: () => ipcRenderer.invoke('mexerica:componentsCheck'),
  mexericaComponentAction: (id, action) =>
    ipcRenderer.invoke('mexerica:componentAction', id, action),
  onMexericaComponents: (cb) => {
    const handler = (_e: unknown, state: Parameters<typeof cb>[0]) => cb(state)

    ipcRenderer.on('mexerica:components:state', handler)

    return () => ipcRenderer.off('mexerica:components:state', handler)
  },
}
