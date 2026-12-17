import { ipcRenderer } from 'electron'

import type { VaultPasswordWindowApi } from '../../../src/mexerica/vault-password/contract'

export const vaultPasswordPreloadApi: VaultPasswordWindowApi = {
  vaultPasswordStatus: () => ipcRenderer.invoke('vaultPassword:status'),
  vaultPasswordNewKey: () => ipcRenderer.invoke('vaultPassword:newKey'),
  vaultPasswordCreate: (kind, secret, fresh) =>
    ipcRenderer.invoke('vaultPassword:create', kind, secret, fresh),
  vaultPasswordUnlock: (secret) => ipcRenderer.invoke('vaultPassword:unlock', secret),
  vaultPasswordSync: () => ipcRenderer.invoke('vaultPassword:sync'),
}
