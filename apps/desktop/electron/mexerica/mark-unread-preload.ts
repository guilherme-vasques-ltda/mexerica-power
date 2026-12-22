import { ipcRenderer } from 'electron'

import type { MarkUnreadWindowApi } from '../../shared/mexerica/mark-unread'

export const markUnreadPreloadApi: MarkUnreadWindowApi = {
  mexericaMarkUnread: (...args) => ipcRenderer.invoke('agent:mexericaMarkUnread', ...args),
}
