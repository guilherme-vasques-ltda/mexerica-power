import { ipcRenderer } from 'electron'

import type { SecretKind } from './crypto.ts'

/** The Vault password part of window.api; service.test.ts checks it against the window contract. */
export const vaultPasswordPreloadApi = {
  vaultPasswordStatus: () => ipcRenderer.invoke('vaultPassword:status'),
  vaultPasswordNewKey: () => ipcRenderer.invoke('vaultPassword:newKey'),
  vaultPasswordCreate: (kind: SecretKind, secret: string, fresh?: boolean) =>
    ipcRenderer.invoke('vaultPassword:create', kind, secret, fresh),
  vaultPasswordUnlock: (secret: string) => ipcRenderer.invoke('vaultPassword:unlock', secret),
  vaultPasswordSync: () => ipcRenderer.invoke('vaultPassword:sync'),
}
