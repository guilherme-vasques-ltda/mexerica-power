import { ipcRenderer } from 'electron'

/** Transcription keys, usage and the provider choice (MEP-944), asked of main. */
export const transcriptionPreloadApi = {
  mexericaTranscriptionCapabilities: () => ipcRenderer.invoke('mexerica:transcriptionCapabilities'),
  mexericaTranscriptionKeys: () => ipcRenderer.invoke('mexerica:transcriptionKeys'),
  mexericaSaveTranscriptionKey: (key: string, provider?: string) =>
    ipcRenderer.invoke('mexerica:saveTranscriptionKey', key, provider),
  mexericaTestTranscriptionKey: (provider?: string) =>
    ipcRenderer.invoke('mexerica:testTranscriptionKey', provider),
  mexericaRemoveTranscriptionKey: (provider?: string) =>
    ipcRenderer.invoke('mexerica:removeTranscriptionKey', provider),
  mexericaTranscriptionUsage: () => ipcRenderer.invoke('mexerica:transcriptionUsage'),
  mexericaTranscriptionPreference: () => ipcRenderer.invoke('mexerica:transcriptionPreference'),
  mexericaSaveTranscriptionPreference: (change: unknown) =>
    ipcRenderer.invoke('mexerica:saveTranscriptionPreference', change),
  mexericaMuseTerms: () => ipcRenderer.invoke('mexerica:museTerms'),
  mexericaAcceptMuseTerms: (version: number) =>
    ipcRenderer.invoke('mexerica:acceptMuseTerms', version),
  mexericaRevokeMuseTerms: () => ipcRenderer.invoke('mexerica:revokeMuseTerms'),
}
