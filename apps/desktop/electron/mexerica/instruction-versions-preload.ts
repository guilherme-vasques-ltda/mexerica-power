import { ipcRenderer } from 'electron'

import type { InstructionVersionsWindowApi } from '../../shared/mexerica/instruction-versions'

export const instructionVersionsPreloadApi: InstructionVersionsWindowApi = {
  mexericaInstructionVersionsOffered: () =>
    ipcRenderer.invoke('mexerica:instructionVersionsOffered'),
  mexericaInstructionVersions: (bot) => ipcRenderer.invoke('mexerica:instructionVersions', bot),
  mexericaInstructionVersion: (request) =>
    ipcRenderer.invoke('mexerica:instructionVersion', request),
  mexericaRestoreInstructions: (request) =>
    ipcRenderer.invoke('mexerica:restoreInstructions', request),
  mexericaInstructionVersionDeleteOffered: () =>
    ipcRenderer.invoke('mexerica:instructionVersionDeleteOffered'),
  mexericaDeleteInstructionVersion: (request) =>
    ipcRenderer.invoke('mexerica:deleteInstructionVersion', request),
}
