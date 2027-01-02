import { ipcRenderer } from 'electron'

import type { VaultRestartWindowApi } from '../../src/mexerica/vault-restart/contract'

/** Starting the Vault again (MEP-539): main holds the challenge, the receipt and the key. */
export const vaultRestartPreloadApi: VaultRestartWindowApi = {
  vaultRestartAvailable: () => ipcRenderer.invoke('vaultRestart:available'),
  vaultRestartNotice: () => ipcRenderer.invoke('vaultRestart:notice'),
  vaultRestartStart: (method) => ipcRenderer.invoke('vaultRestart:start', method),
  vaultRestartAnswer: (answers) => ipcRenderer.invoke('vaultRestart:answer', answers),
  vaultRestartEmailCode: () => ipcRenderer.invoke('vaultRestart:emailCode'),
  vaultRestartFinish: (endOtherSessions) =>
    ipcRenderer.invoke('vaultRestart:finish', endOtherSessions),
  vaultRestartRecover: () => ipcRenderer.invoke('vaultRestart:recover'),
  vaultRestartCancel: () => ipcRenderer.invoke('vaultRestart:cancel'),
}
