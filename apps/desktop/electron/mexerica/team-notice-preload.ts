import { ipcRenderer } from 'electron'

import type { TeamNoticeWindowApi } from '../../shared/mexerica/team-notice'

export const teamNoticePreloadApi: TeamNoticeWindowApi = {
  mexericaTeamNotice: (teamId) => ipcRenderer.invoke('mexerica:teamNotice', teamId),
  mexericaPublishTeamNotice: (teamId, draft) =>
    ipcRenderer.invoke('mexerica:publishTeamNotice', teamId, draft),
  mexericaRemoveTeamNotice: (teamId, seen) =>
    ipcRenderer.invoke('mexerica:removeTeamNotice', teamId, seen),
}
