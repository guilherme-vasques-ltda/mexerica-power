// Original clean-room implementation for Mexerica (MEP-898).
import { ipcRenderer } from 'electron'

import type { MessageSearchParams } from '../../shared/mexerica/message-search'

export const searchPreloadApi = {
  mexericaSearchMemories: (teamId: string, query: string) =>
    ipcRenderer.invoke('mexerica:searchMemories', teamId, query),
  mexericaSearchMessages: (teamId: string, params: MessageSearchParams) =>
    ipcRenderer.invoke('mexerica:searchMessages', teamId, params),
}
