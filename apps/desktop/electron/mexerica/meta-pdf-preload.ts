import { ipcRenderer } from 'electron'

import type { MetaPdfWindowApi } from '../../shared/mexerica/meta-pdf.ts'

export const metaPdfApi = {
  connection: (teamId) => ipcRenderer.invoke('mexerica:metaPdfConnection', teamId),
  connect: (input) => ipcRenderer.invoke('mexerica:metaPdfConnect', input),
  revoke: (input) => ipcRenderer.invoke('mexerica:metaPdfRevoke', input),
  test: (teamId) => ipcRenderer.invoke('mexerica:metaPdfTest', teamId),
  available: (teamId) => ipcRenderer.invoke('mexerica:metaPdfAvailable', teamId),
  preview: (input) => ipcRenderer.invoke('mexerica:metaPdfPreview', input),
  run: (input) => ipcRenderer.invoke('mexerica:metaPdfRun', input),
  discard: (input) => ipcRenderer.invoke('mexerica:metaPdfDiscard', input),
} satisfies MetaPdfWindowApi
