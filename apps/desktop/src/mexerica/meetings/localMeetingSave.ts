// Transcription and Personal Notes save/recovery helpers for local meeting capture.
import {
  buildMeetingNote,
  MEETINGS_CATEGORY,
} from '../../../../../packages/personal-areas/src/meeting-note'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { apply } from '../personal-notes/actions'

import type { MeetingTranscriptLine } from '../../../../../packages/personal-areas/src/meeting-note'
import type { NotesScope } from '../personal-notes/contract'

/** Safe ceiling below backend 25 MB / 90 s transcription limits. */
export const MAX_LOCAL_AUDIO_BYTES = 22 * 1024 * 1024

export type PendingMeetingRecovery = {
  noteId: string
  scope: NotesScope
  title: string
  body: string
  audioBlob: Blob | null
  mimeType: string
  startedAt: number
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

export function stopRecorderSafely(recorder: MediaRecorder | null): Promise<void> {
  if (!recorder || recorder.state === 'inactive') return Promise.resolve()

  return new Promise<void>((resolve) => {
    recorder.addEventListener('stop', () => resolve(), { once: true })
    recorder.stop()
  })
}

export async function transcribeMeetingBlob(
  scope: NotesScope,
  blob: Blob,
  mimeType: string,
  startedAt: number,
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
  if (blob.size === 0 || !window.api?.voiceTranscribe) {
    return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: false }
  }
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const result = await window.api.voiceTranscribe(
      scope.teamId,
      {
        filename: `meeting-${String(startedAt)}.webm`,
        bytes,
        contentType: mimeType,
      },
      t('Meeting recording transcription'),
    )
    const text = typeof result?.text === 'string' ? result.text.trim() : ''

    if (!text) return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: false }

    return {
      transcriptLines: [{ speaker: t('Meeting audio'), text, offsetMs: 0 }],
      transcriptExcerpt: text.length > 220 ? `${text.slice(0, 219).trimEnd()}…` : text,
      keepAudio: false,
    }
  } catch {
    toast.info(
      t('Saved without transcription'),
      t('Transcription was unavailable. Download the audio if you want to retry later.'),
    )

    return { transcriptLines: [], transcriptExcerpt: undefined, keepAudio: true }
  }
}

export function buildMeetingRecovery(input: {
  scope: NotesScope
  title: string
  startedAt: number
  durationMs: number
  participants: string[]
  transcriptLines: MeetingTranscriptLine[]
  transcriptExcerpt: string | undefined
  audioBlob: Blob | null
  mimeType: string
}): PendingMeetingRecovery {
  const built = buildMeetingNote({
    title: input.title || t('Local meeting'),
    startedAt: new Date(input.startedAt),
    durationMs: input.durationMs,
    source: 'local',
    consentConfirmed: true,
    participants: input.participants,
    ...(input.transcriptExcerpt
      ? { transcriptExcerpt: input.transcriptExcerpt }
      : { summaryBullets: [t('Recorded locally without a bot in the call.')] }),
    transcript: input.transcriptLines,
    labels: {
      localSource: t('Recorded on this computer, no bot'),
      consent: t('Participants notified'),
      participants: t('Participants'),
      summary: t('Summary'),
      excerpt: t('Transcript excerpt'),
      transcript: t('Transcript'),
      truncated: t('Transcript shortened to fit the note'),
      speaker: t('Speaker'),
    },
  })

  return {
    noteId: crypto.randomUUID(),
    scope: input.scope,
    title: built.title,
    body: built.body,
    audioBlob: input.audioBlob,
    mimeType: input.mimeType,
    startedAt: input.startedAt,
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
