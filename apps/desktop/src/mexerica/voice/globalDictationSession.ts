// The app's single dictation capture, wired to the microphone, the transcription bridge and
// the clipboard. It keeps one capture on the microphone at a time: a meeting recording cancels
// both dictations before taking it, and the chat's dictation and this one never run together.
import { MAX_GLOBAL_DICTATION_MS } from '../../../../../packages/personal-areas/src/global-dictation'

import { t } from '../../i18n'
import { activeTeam } from '../../lib/analytics'
import { isLocalMeetingRecording } from '../meetings/localMeetingSession'
import { onMeetingStarting } from '../meetings/meetingStartSignal'

import {
  cancelDictationSession,
  getDictationSessionSnapshot,
  subscribeDictationSession,
} from './dictationSession'

import { createDictationCapture } from './globalDictationCapture'
import { claimMic } from './micClaim'
import { openMicrophoneStream } from './microphone'

import type { DictationCaptureDeps, DictationNotice } from './globalDictationCapture'

const noticeListeners = new Set<(notice: DictationNotice) => void>()

/** The microphone, the transcription and their guards, for every dictation outside a chat. */
export const systemDictationDeps = {
  getUserMedia: () => openMicrophoneStream(),
  createRecorder: (stream, onData) => {
    const recorder = new MediaRecorder(stream as MediaStream)

    recorder.ondataavailable = (event) => onData(event.data)

    return recorder
  },
  transcribe: async (teamId, blob, mimeType, current) => {
    if (!window.api?.voiceTranscribe) throw new Error('unavailable')
    const bytes = new Uint8Array(await blob.arrayBuffer())

    if (!current()) return ''
    const result = await window.api.voiceTranscribe(
      teamId,
      {
        filename: `dictation-${String(Date.now())}.webm`,
        bytes,
        contentType: mimeType,
      },
      t('Global voice dictation'),
    )

    return typeof result?.text === 'string' ? result.text : ''
  },
  activeTeam,
  micBusy: () =>
    isLocalMeetingRecording()
      ? 'meeting'
      : getDictationSessionSnapshot().phase === 'idle'
        ? null
        : 'dictation',
  claimMic: () => claimMic('global'),
  maxMs: MAX_GLOBAL_DICTATION_MS,
} satisfies Partial<DictationCaptureDeps>

export const globalDictation = createDictationCapture({
  ...systemDictationDeps,
  deliver: async (text) => {
    await window.api?.globalDictationCopy?.(text)
  },
  inBackground: () => !document.hasFocus(),
  notify: (notice) => {
    for (const listener of noticeListeners) listener(notice)
  },
})

onMeetingStarting(() => {
  globalDictation.cancel()
  cancelDictationSession()
})

subscribeDictationSession(() => {
  if (getDictationSessionSnapshot().phase === 'idle') return
  if (isLocalMeetingRecording()) cancelDictationSession()
  else globalDictation.cancel()
})

export function onDictationNotice(listener: (notice: DictationNotice) => void): () => void {
  noticeListeners.add(listener)

  return () => noticeListeners.delete(listener)
}
