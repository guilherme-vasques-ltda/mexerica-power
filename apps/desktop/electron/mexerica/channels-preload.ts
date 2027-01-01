import { ipcRenderer } from 'electron'

import type { ChannelsWindowApi } from '../../shared/mexerica/channels'

export const channelsPreloadApi: ChannelsWindowApi = {
  mexericaOpenChannels: (teamId, search, cursor) =>
    ipcRenderer.invoke('mexerica:openChannels', teamId, search, cursor),
  mexericaCreateChannel: (teamId, title, generalAccess) =>
    ipcRenderer.invoke('mexerica:createChannel', teamId, title, generalAccess),
  mexericaSetBotRole: (teamId, bot, role) =>
    ipcRenderer.invoke('mexerica:setBotRole', teamId, bot, role),
}
