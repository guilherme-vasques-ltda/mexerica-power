import { ipcRenderer } from 'electron'

import type { ChatSummaryWindowApi } from '../../shared/mexerica/chat-summary'

export const chatSummaryPreloadApi: ChatSummaryWindowApi = {
  mexericaChatSummaryAvailable: () => ipcRenderer.invoke('mexerica:chatSummaryAvailable'),
  mexericaChatSummary: (teamId, sessionId, locale) =>
    ipcRenderer.invoke('mexerica:chatSummary', teamId, sessionId, locale),
  mexericaChatSummarySources: (teamId, sessionId, messageIds) =>
    ipcRenderer.invoke('mexerica:chatSummarySources', teamId, sessionId, messageIds),
}
