import { ipcRenderer } from 'electron'

import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
} from '../../src/mexerica/connection-names'

/** The bridge calls Mexerica adds to the Desktop window API (see src/mexerica/window-api.ts). */
export function mexericaPreloadApi() {
  return {
    atlasConnectionNames: (target: ConnectionNameTarget) =>
      ipcRenderer.invoke('atlas:connectionNames', target),
    atlasRenameConnection: (target: ConnectionNameTarget, change: ConnectionRenameChange) =>
      ipcRenderer.invoke('atlas:renameConnection', target, change),
  }
}
