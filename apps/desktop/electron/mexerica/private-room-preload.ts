import { ipcRenderer } from 'electron'

import type { PrivateRoomWindowApi } from '../../src/mexerica/private-room/contract'

/** Private conversations (MEP-396 pilot): main seals and opens; the renderer only sees text. */
export const privateRoomPreloadApi: PrivateRoomWindowApi = {
  mexericaPrivateCapabilities: () => ipcRenderer.invoke('mexerica:privateCapabilities'),
  mexericaPrivateHost: (botRuntimeId) => ipcRenderer.invoke('mexerica:privateHost', botRuntimeId),
  mexericaPrivateCreate: (botSessionId, botRuntimeId, confirmed) =>
    ipcRenderer.invoke('mexerica:privateCreate', botSessionId, botRuntimeId, confirmed),
  mexericaPrivateSend: (room, text) => ipcRenderer.invoke('mexerica:privateSend', room, text),
  mexericaPrivateRead: (room, after) => ipcRenderer.invoke('mexerica:privateRead', room, after),
}
