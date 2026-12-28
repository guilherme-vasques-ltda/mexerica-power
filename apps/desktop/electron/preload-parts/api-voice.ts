import { ipcRenderer } from 'electron'

export const voiceApi = {
  voiceTranscribe: (
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ) => ipcRenderer.invoke('voice:transcribe', teamId, file, prompt),
  globalDictationGetState: () => ipcRenderer.invoke('global-dictation:get-state'),
  globalDictationConfigure: (patch: { enabled?: boolean; shortcut?: string }) =>
    ipcRenderer.invoke('global-dictation:configure', patch),
  globalDictationMic: (action: 'claim' | 'release', kind: 'chat' | 'global' | 'meeting') =>
    ipcRenderer.invoke('global-dictation:mic', action, kind),
  meetingUnsaved: (unsaved: boolean) => ipcRenderer.invoke('meeting:unsaved', unsaved),
  globalDictationCopy: (text: string) => ipcRenderer.invoke('global-dictation:copy', text),
  onGlobalDictationTriggered: (
    listener: (payload: { pausedForMeeting: boolean }) => void,
  ): (() => void) => {
    const wrapped = (_event: unknown, payload: { pausedForMeeting: boolean }) => {
      listener(payload)
    }

    ipcRenderer.on('global-dictation:triggered', wrapped)

    return () => ipcRenderer.removeListener('global-dictation:triggered', wrapped)
  },
  onGlobalDictationCancel: (listener: (payload: { meeting: boolean }) => void): (() => void) => {
    const wrapped = (_event: unknown, payload: { meeting: boolean }) => listener(payload)

    ipcRenderer.on('global-dictation:cancel', wrapped)

    return () => ipcRenderer.removeListener('global-dictation:cancel', wrapped)
  },
}
