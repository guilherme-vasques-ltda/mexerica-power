// Transcription and Personal Notes save/recovery helpers for local meeting capture.
import {
  buildMeetingNote,
  MEETINGS_CATEGORY,
} from '../../../../../packages/personal-areas/src/meeting-note'

import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { apply } from '../personal-notes/actions'
import { recordingFailure, transcribeRecording } from '../voice/use-dictation-transcriber'
import { MicBusyError } from '../voice/micClaim'
import { isMicrophoneMissing, microphoneMissingText } from '../voice/microphone'
import { voiceToTextAccount } from '../voice/voice-to-text'

import type { MeetingTranscriptLine } from '../../../../../packages/personal-areas/src/meeting-note'
import type { NotesScope } from '../personal-notes/contract'

/** Safe ceiling below backend 25 MB / 90 s transcription limits. */
export const MAX_LOCAL_AUDIO_BYTES = 22 * 1024 * 1024

export type MeetingRecoverySource = {
  scope: NotesScope
  title: string
  startedAt: number
  durationMs: number
  participants: string[]
  mimeType: string
  /** The person left the summary on for this recording. */
  summarize: boolean
}

export type PendingMeetingRecovery = {
  noteId: string
  scope: NotesScope
  title: string
  body: string
  audioBlob: Blob | null
  mimeType: string
  startedAt: number
  /** False while the audio still waits for a transcript; a retry transcribes it again. */
  transcribed: boolean
  source: MeetingRecoverySource
}

export type LocalMeetingUIState = {
  phase: 'idle' | 'starting' | 'recording' | 'transcribing' | 'saving' | 'error'
  title: string
  elapsedMs: number
  warningShown: boolean
  error: string | null
  recovery: PendingMeetingRecovery | null
}

export const IDLE_LOCAL_MEETING_UI: LocalMeetingUIState = {
  phase: 'idle',
  title: '',
  elapsedMs: 0,
  warningShown: false,
  error: null,
  recovery: null,
}

let unloadBound = false

/** Asks before closing the window while a meeting is being recorded, saved or kept. */
export function bindUnloadGuard(busy: () => boolean): void {
  if (unloadBound || typeof window === 'undefined') return
  unloadBound = true
  window.addEventListener('beforeunload', (event) => {
    if (!busy()) return
    event.preventDefault()
    event.returnValue = ''
  })
}

export function stopRecorderSafely(recorder: MediaRecorder | null): Promise<void> {
  if (!recorder || recorder.state === 'inactive') return Promise.resolve()

  return new Promise<void>((resolve) => {
    recorder.addEventListener('stop', () => resolve(), { once: true })
    try {
      recorder.stop()
    } catch {
      resolve()
    }
  })
}

export async function transcribeMeetingBlob(
  { scope, mimeType, startedAt, durationMs }: MeetingRecoverySource,
  blob: Blob,
): Promise<{
  transcriptLines: MeetingTranscriptLine[]
  transcriptExcerpt: string | undefined
  keepAudio: boolean
}> {
  if (blob.size > MAX_LOCAL_AUDIO_BYTES) {
    toast.info(
      t('Recording too large to transcribe'),
      t('You can download the audio file from the recovery bar.'),
    )

    return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: true }
  }
  if (blob.size === 0)
    return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: false }
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const reply = await transcribeRecording(
      scope.teamId,
      {
        filename: `meeting-${String(startedAt)}.webm`,
        bytes,
        contentType: mimeType,
        seconds: Math.max(1, Math.round(durationMs / 1_000)),
      },
      () => true,
      voiceToTextAccount(scope.userId, scope.server),
    )
    const text = reply.trim()

    if (!text) return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: true }

    return {
      transcriptLines: [{ speaker: t('Meeting audio'), text, offsetMs: 0 }],
      transcriptExcerpt: text.length > 220 ? `${text.slice(0, 219).trimEnd()}…` : text,
      keepAudio: false,
    }
  } catch (err) {
    toast.info(
      t('Saved without transcription'),
      recordingFailure(err) ??
        t('Transcription was unavailable. Download the audio if you want to retry later.'),
    )

    return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: true }
  }
}

export function buildMeetingRecovery(
  source: MeetingRecoverySource,
  transcript: {
    transcriptLines: MeetingTranscriptLine[]
    transcriptExcerpt: string | undefined
    audio: Blob
    keepAudio: boolean
  },
  noteId: string = crypto.randomUUID(),
): PendingMeetingRecovery {
  const input = { ...source, ...transcript }
  const built = buildMeetingNote({
    title: input.title || t('Local meeting'),
    startedAt: new Date(input.startedAt),
    dateLabel: new Date(input.startedAt).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
    durationMs: input.durationMs,
    source: 'local',
    consentConfirmed: true,
    participants: input.participants,
    ...(input.transcriptExcerpt
      ? { transcriptExcerpt: input.transcriptExcerpt }
      : { summaryBullets: [t('Recorded locally without a bot in the call.')] }),
    transcript: input.transcriptLines,
    labels: {
      localSource: t('Recorded on this computer'),
      consent: t('Participants notified'),
      duration: t('Duration'),
      participants: t('Participants'),
      summary: t('Summary'),
      excerpt: t('Transcript excerpt'),
      transcript: t('Transcript'),
      truncated: t('Transcript shortened to fit the note'),
      speaker: t('Speaker'),
    },
  })

  return {
    noteId,
    scope: source.scope,
    title: built.title,
    body: built.body,
    audioBlob: transcript.keepAudio && transcript.audio.size > 0 ? transcript.audio : null,
    mimeType: source.mimeType,
    startedAt: source.startedAt,
    transcribed: !transcript.keepAudio,
    source,
  }
}

export async function saveMeetingNote(recovery: PendingMeetingRecovery): Promise<void> {
  await apply(recovery.scope, {
    kind: 'note.create',
    id: recovery.noteId,
    fields: {
      title: recovery.title,
      body: recovery.body,
      category: MEETINGS_CATEGORY,
    },
  })
}

export function triggerRecoveryDownload(recovery: PendingMeetingRecovery | null): void {
  const blob = recovery?.audioBlob

  if (!blob) return
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = `meeting-${String(recovery.startedAt)}.webm`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function copyMeetingBody(body: string | undefined): Promise<void> {
  if (!body) return
  try {
    await navigator.clipboard.writeText(body)
    toast.success(t('Copied'), t('Meeting text copied to clipboard.'))
  } catch {
    toast.error(t('Could not copy'), t('Select and copy the text manually.'))
  }
}

/** Why a meeting could not start recording, in words the person can act on. */
export function startFailure(cause: unknown): string {
  if (isMicrophoneMissing(cause)) return microphoneMissingText()

  return cause instanceof MicBusyError
    ? t('The microphone is already recording in a conversation. Finish that first.')
    : t('Check microphone permission in your system settings and try again.')
}
