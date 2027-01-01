import { ipcRenderer } from 'electron'

import type { QuickQuestionWindowApi } from '../../shared/mexerica/quick-question'

export const quickQuestionPreloadApi: QuickQuestionWindowApi = {
  mexericaQuickQuestionOffer: (teamId) => ipcRenderer.invoke('mexerica:quickQuestionOffer', teamId),
  mexericaAskQuickQuestion: (request) => ipcRenderer.invoke('mexerica:askQuickQuestion', request),
  mexericaCancelQuickQuestion: (id) => ipcRenderer.invoke('mexerica:cancelQuickQuestion', id),
  mexericaContinueQuickQuestion: (request) =>
    ipcRenderer.invoke('mexerica:continueQuickQuestion', request),
}
