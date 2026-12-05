import { BrowserWindow } from 'electron'

import { connectCatalogInWindow } from './composio-connections'
import { openConnectWindow } from './connect-window'
import { answerChatConnect } from './connection-policies'

import type { ChatConnectAnswer } from '../../src/mexerica/chat-connect/contract'
import type { IpcMainInvokeEvent } from 'electron'

/** The Mexerica Plugins card in the chat: connecting in a window over the app, then its answer. */
export const chatConnectChannels = {
  'atlas:connectCatalogInWindow': (e: IpcMainInvokeEvent, teamId: string, toolkit: string) =>
    connectCatalogInWindow(teamId, toolkit, (url, isReturn) =>
      openConnectWindow(BrowserWindow.fromWebContents(e.sender), url, isReturn),
    ),
  'atlas:chatConnectAnswer': (_e: unknown, teamId: string, answer: ChatConnectAnswer) =>
    answerChatConnect(teamId, answer),
}
