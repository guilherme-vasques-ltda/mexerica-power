import { ipcRenderer } from 'electron'

import type { ChatSummaryWindowApi } from '../../shared/mexerica/chat-summary'

export const chatSummaryPreloadApi: ChatSummaryWindowApi = {
  mexericaWorkImages: (teamId, sessionId, before) =>
    ipcRenderer.invoke('mexerica:workImages', teamId, sessionId, before),
  mexericaChatSummaryAvailable: () => ipcRenderer.invoke('mexerica:chatSummaryAvailable'),
  mexericaChatSummary: (teamId, sessionId, locale) =>
    ipcRenderer.invoke('mexerica:chatSummary', teamId, sessionId, locale),
  mexericaChatSummarySources: (teamId, sessionId, sources) =>
    ipcRenderer.invoke('mexerica:chatSummarySources', teamId, sessionId, sources),
}
