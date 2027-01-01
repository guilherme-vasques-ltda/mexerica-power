import { ipcRenderer } from 'electron'

import type { SavedAnswersWindowApi } from '../../shared/mexerica/saved-answers'

export const savedAnswersPreloadApi: SavedAnswersWindowApi = {
  mexericaSavedAnswersOffered: (teamId) =>
    ipcRenderer.invoke('mexerica:savedAnswersOffered', teamId),
  mexericaSavedAnswers: (teamId) => ipcRenderer.invoke('mexerica:savedAnswers', teamId),
  mexericaKeepableQuestion: (teamId, requestId) =>
    ipcRenderer.invoke('mexerica:keepableQuestion', teamId, requestId),
  mexericaKeepAnswer: (teamId, requestId, where) =>
    ipcRenderer.invoke('mexerica:keepAnswer', teamId, requestId, where),
  mexericaChangeSavedAnswer: (teamId, id, change) =>
    ipcRenderer.invoke('mexerica:changeSavedAnswer', teamId, id, change),
  mexericaDeleteSavedAnswer: (teamId, id) =>
    ipcRenderer.invoke('mexerica:deleteSavedAnswer', teamId, id),
}
