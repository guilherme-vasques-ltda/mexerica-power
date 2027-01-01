import { ipcRenderer } from 'electron'

import type { LocalDictationWindowApi } from '../../../shared/mexerica/voice/local-dictation.ts'

export const localDictationPreloadApi: LocalDictationWindowApi = {
  mexericaLocalDictation: (action) => ipcRenderer.invoke('mexerica:localDictation', action),
  mexericaTranscribeLocally: (wav) => ipcRenderer.invoke('mexerica:transcribeLocally', wav),
}
