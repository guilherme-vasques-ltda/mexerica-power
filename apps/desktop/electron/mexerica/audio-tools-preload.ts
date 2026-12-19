import { ipcRenderer } from 'electron'

import type { AudioToolsTarget } from './audio-tools.ts'

/** Audio tools for Bots (MEP-945), asked of main, which holds the sign-in. */
export const audioToolsPreloadApi = {
  mexericaAudioTools: (teamId: string, target: AudioToolsTarget, body?: unknown) =>
    ipcRenderer.invoke('mexerica:audioTools', teamId, target, body),
}
