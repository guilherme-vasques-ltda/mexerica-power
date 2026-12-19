import { ipcRenderer } from 'electron'

import type { VoiceCostTarget } from './voice-cost.ts'

/** Voice cost (MEP-947), asked of main, which holds the sign-in. */
export const voiceCostPreloadApi = {
  mexericaVoiceCost: (target?: VoiceCostTarget) => ipcRenderer.invoke('mexerica:voiceCost', target),
}
