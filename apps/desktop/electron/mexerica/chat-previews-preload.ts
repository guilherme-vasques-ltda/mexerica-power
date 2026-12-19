import { ipcRenderer } from 'electron'

import type { ChatPreviewSettings, MapPinRequest } from '../../shared/mexerica/chat-previews.ts'

/** Link previews and maps in chat, asked of main, which holds the sign-in. */
export const chatPreviewsPreloadApi = {
  mexericaChatLinkPreview: (teamId: string, url: string) =>
    ipcRenderer.invoke('mexerica:chatLinkPreview', teamId, url),
  mexericaChatMap: (teamId: string, pins: MapPinRequest[], zoom?: number) =>
    ipcRenderer.invoke('mexerica:chatMap', teamId, pins, zoom),
  mexericaChatPreviewSettings: (teamId: string) =>
    ipcRenderer.invoke('mexerica:chatPreviewSettings', teamId),
  mexericaChatSavePreviewSettings: (teamId: string, settings: Partial<ChatPreviewSettings>) =>
    ipcRenderer.invoke('mexerica:chatSavePreviewSettings', teamId, settings),
}
