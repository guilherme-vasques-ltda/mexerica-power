// The app's single dictation capture, wired to the microphone, the transcription bridge and
// the clipboard. A meeting recording cancels it before taking the microphone.
import { MAX_GLOBAL_DICTATION_MS } from '../../../../../packages/personal-areas/src/global-dictation'

import { t } from '../../i18n'
import { activeTeam } from '../../lib/analytics'
import { isLocalMeetingRecording } from '../meetings/localMeetingSession'
import { onMeetingStarting } from '../meetings/meetingStartSignal'

import { createDictationCapture } from './globalDictationCapture'

import type { DictationNotice } from './globalDictationCapture'

const noticeListeners = new Set<(notice: DictationNotice) => void>()

export const globalDictation = createDictationCapture({
  getUserMedia: () => navigator.mediaDevices.getUserMedia({ audio: true }),
  createRecorder: (stream, onData) => {
    const recorder = new MediaRecorder(stream as MediaStream)

    recorder.ondataavailable = (event) => onData(event.data)

    return recorder
  },
  transcribe: async (teamId, blob, mimeType) => {
    if (!window.api?.voiceTranscribe) throw new Error('unavailable')
    const result = await window.api.voiceTranscribe(
      teamId,
      {
        filename: `dictation-${String(Date.now())}.webm`,
        bytes: new Uint8Array(await blob.arrayBuffer()),
        contentType: mimeType,
      },
      t('Global voice dictation'),
    )

    return typeof result?.text === 'string' ? result.text : ''
  },
  deliver: async (text) => {
    await window.api?.globalDictationSaveLast?.(text)
  },
  activeTeam,
  meetingActive: isLocalMeetingRecording,
  inBackground: () => !document.hasFocus(),
  notify: (notice) => {
    for (const listener of noticeListeners) listener(notice)
  },
  maxMs: MAX_GLOBAL_DICTATION_MS,
})

onMeetingStarting(() => globalDictation.cancel())

export function onDictationNotice(listener: (notice: DictationNotice) => void): () => void {
  noticeListeners.add(listener)

  return () => noticeListeners.delete(listener)
}
