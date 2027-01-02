import { ipcRenderer } from 'electron'

import type { GuestFoldersWindowApi } from '../../../shared/mexerica/guest-folders'

export const guestFoldersPreloadApi: GuestFoldersWindowApi = {
  mexericaGuestFoldersOffered: (teamId) =>
    ipcRenderer.invoke('mexerica:guestFoldersOffered', teamId),
  mexericaGuestFolder: (teamId, sessionId) =>
    ipcRenderer.invoke('mexerica:guestFolder', teamId, sessionId),
  mexericaInviteGuest: (teamId, sessionId, invite) =>
    ipcRenderer.invoke('mexerica:inviteGuest', teamId, sessionId, invite),
  mexericaUpdateGuest: (teamId, sessionId, guestId, change) =>
    ipcRenderer.invoke('mexerica:updateGuest', teamId, sessionId, guestId, change),
  mexericaRevokeGuest: (teamId, sessionId, guestId) =>
    ipcRenderer.invoke('mexerica:revokeGuest', teamId, sessionId, guestId),
}
