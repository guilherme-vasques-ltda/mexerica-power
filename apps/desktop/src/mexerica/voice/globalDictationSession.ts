// The app's single dictation capture, wired to the microphone, the transcription bridge and
// the clipboard. It keeps one capture on the microphone at a time: a meeting recording cancels
// both dictations before taking it, and the chat's dictation and this one never run together.
import { MAX_GLOBAL_DICTATION_MS } from '../../../../../packages/personal-areas/src/global-dictation'

import { activeTeam } from '../../lib/analytics'
import { isLocalMeetingRecording } from '../meetings/localMeetingSession'
import { onMeetingStarting } from '../meetings/meetingStartSignal'

import {
  cancelDictationSession,
  getDictationSessionSnapshot,
  subscribeDictationSession,
} from './dictationSession'

import { TakeDiscarded } from './dictation-take'
import { createDictationCapture } from './globalDictationCapture'
import { claimMic } from './micClaim'
import { recordingFailure, transcribeRecording } from './use-dictation-transcriber'
import { openMicrophoneStream } from './microphone'

import type { DictationCaptureDeps, DictationNotice } from './globalDictationCapture'

type NoticeListener = (notice: DictationNotice, reason?: string) => void

const noticeListeners = new Set<NoticeListener>()

/** The microphone, the transcription and their guards, for every dictation outside a chat. */
export const systemDictationDeps = {
  getUserMedia: () => openMicrophoneStream(),
  createRecorder: (stream, onData) => {
    const recorder = new MediaRecorder(stream as MediaStream)

    recorder.ondataavailable = (event) => onData(event.data)

    return recorder
  },
  account: async () => {
    const signed = await window.api.mexericaDictationAccount?.().catch(() => null)

    return signed?.account ?? null
  },
  transcribe: async (teamId, blob, mimeType, current, recordedBy) => {
    const bytes = new Uint8Array(await blob.arrayBuffer())

    try {
      return await transcribeRecording(
        teamId,
        { filename: `dictation-${String(Date.now())}.webm`, bytes, contentType: mimeType },
        current,
        (await recordedBy) ?? null,
      )
    } catch (err) {
      if (err instanceof TakeDiscarded) return ''
      throw err
    }
  },
  failure: recordingFailure,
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
  notify: (notice, reason) => {
    for (const listener of noticeListeners) listener(notice, reason)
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

export function onDictationNotice(listener: NoticeListener): () => void {
  noticeListeners.add(listener)

  return () => noticeListeners.delete(listener)
}
