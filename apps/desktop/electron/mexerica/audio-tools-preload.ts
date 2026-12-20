import { ipcRenderer } from 'electron'

import type { AudioToolsTarget } from './audio-tools.ts'
import type { VoiceCostTarget } from './voice-cost.ts'

/** Audio tools for Bots (MEP-945), asked of main, which holds the sign-in. */
export const audioToolsPreloadApi = {
  mexericaAudioTools: (teamId: string, target: AudioToolsTarget, body?: unknown) =>
    ipcRenderer.invoke('mexerica:audioTools', teamId, target, body),
}

/** Voice cost (MEP-947), which also counts the audio tools, asked of main the same way. */
export const voiceCostPreloadApi = {
  mexericaVoiceCost: (target?: VoiceCostTarget) => ipcRenderer.invoke('mexerica:voiceCost', target),
}
