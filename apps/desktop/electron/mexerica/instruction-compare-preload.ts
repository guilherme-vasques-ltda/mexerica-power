import { ipcRenderer } from 'electron'

import type { InstructionCompareWindowApi } from '../../shared/mexerica/instruction-compare'

export const instructionComparePreloadApi: InstructionCompareWindowApi = {
  mexericaInstructionCompareOffered: () => ipcRenderer.invoke('mexerica:instructionCompareOffered'),
  mexericaInstructionComparisons: (bot) =>
    ipcRenderer.invoke('mexerica:instructionComparisons', bot),
  mexericaStartInstructionComparison: (request) =>
    ipcRenderer.invoke('mexerica:startInstructionComparison', request),
  mexericaInstructionComparison: (request) =>
    ipcRenderer.invoke('mexerica:instructionComparison', request),
  mexericaStopInstructionComparison: (request) =>
    ipcRenderer.invoke('mexerica:stopInstructionComparison', request),
  mexericaResumeInstructionComparison: (request) =>
    ipcRenderer.invoke('mexerica:resumeInstructionComparison', request),
  mexericaChooseInstructionComparison: (request) =>
    ipcRenderer.invoke('mexerica:chooseInstructionComparison', request),
}
