import { ipcRenderer } from 'electron'

import type { BotInterviewWindowApi } from '../../shared/mexerica/bot-interview'

export const botInterviewPreloadApi: BotInterviewWindowApi = {
  mexericaAutomationDraftOffered: () => ipcRenderer.invoke('mexerica:automationDraftOffered'),
  mexericaSuggestAutomationDraft: (request) =>
    ipcRenderer.invoke('mexerica:suggestAutomationDraft', request),
  mexericaBotInterviewOffered: () => ipcRenderer.invoke('mexerica:botInterviewOffered'),
  mexericaBotInterviews: (bot) => ipcRenderer.invoke('mexerica:botInterviews', bot),
  mexericaSuggestInterviews: (request) => ipcRenderer.invoke('mexerica:suggestInterviews', request),
  mexericaStartInterview: (request) => ipcRenderer.invoke('mexerica:startInterview', request),
  mexericaCancelInterview: (request) => ipcRenderer.invoke('mexerica:cancelInterview', request),
  mexericaReviewInterview: (request) => ipcRenderer.invoke('mexerica:reviewInterview', request),
  mexericaAdjustInterview: (request) => ipcRenderer.invoke('mexerica:adjustInterview', request),
}
