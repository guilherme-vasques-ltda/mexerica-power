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
  globalDictationSetMeetingActive: (active: boolean) =>
    ipcRenderer.invoke('global-dictation:set-meeting-active', active),
  globalDictationSaveLast: (text: string) => ipcRenderer.invoke('global-dictation:save-last', text),
  globalDictationCopyLast: () => ipcRenderer.invoke('global-dictation:copy-last'),
  onGlobalDictationTriggered: (
    listener: (payload: { pausedForMeeting: boolean }) => void,
  ): (() => void) => {
    const wrapped = (_event: unknown, payload: { pausedForMeeting: boolean }) => {
      listener(payload)
    }

    ipcRenderer.on('global-dictation:triggered', wrapped)

    return () => ipcRenderer.removeListener('global-dictation:triggered', wrapped)
  },
}
