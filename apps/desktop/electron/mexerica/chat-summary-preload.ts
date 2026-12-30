// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { ChatSummaryWindowApi } from '../../shared/mexerica/chat-summary'

export const chatSummaryPreloadApi: ChatSummaryWindowApi = {
  mexericaWorkImages: (teamId, sessionId, before) =>
    ipcRenderer.invoke('mexerica:workImages', teamId, sessionId, before),
  mexericaExcerptQuestionAvailable: (scope, source) =>
    ipcRenderer.invoke('mexerica:excerptQuestionAvailable', scope, source),
  mexericaAskExcerpt: (id, request) => ipcRenderer.invoke('mexerica:askExcerpt', id, request),
  mexericaCancelExcerpt: (id) => ipcRenderer.invoke('mexerica:cancelExcerpt', id),
  mexericaChatSummaryAvailable: () => ipcRenderer.invoke('mexerica:chatSummaryAvailable'),
  mexericaChatSummary: (teamId, sessionId, locale) =>
    ipcRenderer.invoke('mexerica:chatSummary', teamId, sessionId, locale),
  mexericaChatSummarySources: (teamId, sessionId, sources) =>
    ipcRenderer.invoke('mexerica:chatSummarySources', teamId, sessionId, sources),
}
