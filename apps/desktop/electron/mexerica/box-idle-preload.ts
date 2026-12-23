import { ipcRenderer } from 'electron'

/** When a computer on the team's own account pauses by itself, asked of main. */
export const boxIdlePreloadApi = {
  mexericaSetBoxIdle: (deviceId: string, teamId: string, minutes: number) =>
    ipcRenderer.invoke('agent:mexericaSetBoxIdle', deviceId, teamId, minutes),
}
