import { ipcRenderer } from 'electron'

import type { VaultEntriesWindowApi } from '../../../src/mexerica/vault-entries/contract'

/** Typed Vault entries (MEP-561): main seals, opens and copies; the window asks. */
export const vaultEntriesPreloadApi: VaultEntriesWindowApi = {
  vaultEntriesAvailable: () => ipcRenderer.invoke('vaultEntries:available'),
  vaultEntriesDocuments: () => ipcRenderer.invoke('vaultEntries:documents'),
  vaultEntriesList: () => ipcRenderer.invoke('vaultEntries:list'),
  vaultEntryOpen: (id) => ipcRenderer.invoke('vaultEntries:open', id),
  vaultEntryReveal: (id, field) => ipcRenderer.invoke('vaultEntries:reveal', id, field),
  vaultEntryCopy: (id, field) => ipcRenderer.invoke('vaultEntries:copy', id, field),
  vaultEntrySave: (form, at) => ipcRenderer.invoke('vaultEntries:save', form, at),
  vaultEntryRemove: (id, revision) => ipcRenderer.invoke('vaultEntries:remove', id, revision),
  vaultEntryFromLegacy: (name, title) => ipcRenderer.invoke('vaultEntries:fromLegacy', name, title),
  vaultEntriesRotate: () => ipcRenderer.invoke('vaultEntries:rotate'),
  vaultEntryPickFile: () => ipcRenderer.invoke('vaultEntries:pickFile'),
  vaultEntrySaveFileCopy: (id) => ipcRenderer.invoke('vaultEntries:saveFileCopy', id),
  // A login's one-time code (MEP-804): its state, setup window, confirmation and removal only.
  // Saving the link is not here: only the setup window's own preload sends it.
  vaultTotpState: (id) => ipcRenderer.invoke('vaultTotp:state', id),
  vaultTotpSetup: (id, revision) => ipcRenderer.invoke('vaultTotp:setup', id, revision),
  vaultTotpConfirm: (id, revision) => ipcRenderer.invoke('vaultTotp:confirm', id, revision),
  vaultTotpRemove: (id) => ipcRenderer.invoke('vaultTotp:remove', id),
}
