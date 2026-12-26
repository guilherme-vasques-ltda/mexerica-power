import { ipcRenderer } from 'electron'

import type { ReplySuggestionsWindowApi } from '../../shared/mexerica/reply-suggestions'

export const replySuggestionsPreloadApi: ReplySuggestionsWindowApi = {
  mexericaReplySwitch: (teamId) => ipcRenderer.invoke('mexerica:replySwitch', teamId),
  mexericaSetReplySwitch: (enabled) => ipcRenderer.invoke('mexerica:setReplySwitch', enabled),
  mexericaSetReplyPreferences: (teamId, preferences) =>
    ipcRenderer.invoke('mexerica:setReplyPreferences', teamId, preferences),
  mexericaReplySuggestions: (channelId, messageId) =>
    ipcRenderer.invoke('mexerica:replySuggestions', channelId, messageId),
}
