import { ipcRenderer } from 'electron'

import type { InstructionReviewWindowApi } from '../../shared/mexerica/instruction-review'

export const instructionReviewPreloadApi: InstructionReviewWindowApi = {
  mexericaInstructionReviewOffered: () => ipcRenderer.invoke('mexerica:instructionReviewOffered'),
  mexericaReviewInstructions: (request) =>
    ipcRenderer.invoke('mexerica:reviewInstructions', request),
}
