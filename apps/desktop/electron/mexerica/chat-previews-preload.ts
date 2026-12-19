import { ipcRenderer } from 'electron'

import type { ChatPreviewSettings } from '../../shared/mexerica/chat-previews.ts'

/** Link previews in chat, asked of main, which holds the sign-in. */
export const chatPreviewsPreloadApi = {
  mexericaChatLinkPreview: (teamId: string, url: string) =>
    ipcRenderer.invoke('mexerica:chatLinkPreview', teamId, url),
  mexericaChatPreviewSettings: (teamId: string) =>
    ipcRenderer.invoke('mexerica:chatPreviewSettings', teamId),
  mexericaChatSavePreviewSettings: (teamId: string, settings: ChatPreviewSettings) =>
    ipcRenderer.invoke('mexerica:chatSavePreviewSettings', teamId, settings),
}
