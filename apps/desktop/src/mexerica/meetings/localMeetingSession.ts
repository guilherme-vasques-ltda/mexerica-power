// App-level store for bot-free local meeting capture.
// Lives outside the Notes view so navigating away never discards an active recording,
// prevents double-click microphone leaks, notifies global dictation to pause, and retains
// unsaved notes/audio for retry or download if transcription or saving fails.
import { createLocalMeetingController } from '../../../../../packages/personal-areas/src/local-meeting'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  buildMeetingRecovery,
  copyMeetingBody,
  IDLE_LOCAL_MEETING_UI,
  saveMeetingNote,
  stopRecorderSafely,
  transcribeMeetingBlob,
  triggerRecoveryDownload,
} from './localMeetingSave'
import { announceMeetingStarting } from './meetingStartSignal'

import type { NotesScope } from '../personal-notes/contract'
import type { LocalMeetingUIState } from './localMeetingSave'

/** Safe ceiling below backend 25 MB / 90 s transcription limits. */
export const MAX_LOCAL_MEETING_MS = 20 * 60_000
export const WARN_LOCAL_MEETING_MS = 18 * 60_000
export { MAX_LOCAL_AUDIO_BYTES } from './localMeetingSave'
export type { LocalMeetingUIState, PendingMeetingRecovery } from './localMeetingSave'

const controller = createLocalMeetingController()
const listeners = new Set<() => void>()

let activeRecorder: MediaRecorder | null = null
let activeStream: MediaStream | null = null
let activeChunks: Blob[] = []
let activeScope: NotesScope | null = null
let activeParticipants: string[] = []
let activeOnSaved: ((noteId: string) => void) | undefined
let elapsedTimer: ReturnType<typeof setInterval> | null = null
let warnTimer: ReturnType<typeof setTimeout> | null = null
let capTimer: ReturnType<typeof setTimeout> | null = null
let startingInFlight = false
let unloadBound = false
let uiState: LocalMeetingUIState = IDLE_LOCAL_MEETING_UI

function emit(patch: Partial<LocalMeetingUIState>): void {
  uiState = { ...uiState, ...patch }
  for (const listener of listeners) listener()
}

function setMeetingActiveFlag(active: boolean): void {
  try {
    void window.api?.globalDictationSetMeetingActive?.(active)
  } catch {
    // ignore IPC absence on web builds
  }
}

function releaseMedia(): void {
  if (elapsedTimer !== null) clearInterval(elapsedTimer)
  if (warnTimer !== null) clearTimeout(warnTimer)
  if (capTimer !== null) clearTimeout(capTimer)
  elapsedTimer = null
  warnTimer = null
  capTimer = null
  if (activeStream) {
    for (const track of activeStream.getTracks()) track.stop()
    activeStream = null
  }
  activeRecorder = null
  setMeetingActiveFlag(false)
}

function ensureUnloadGuard(): void {
  if (unloadBound || typeof window === 'undefined') return
  unloadBound = true
  window.addEventListener('beforeunload', (event) => {
    if (
      uiState.phase === 'recording' ||
      uiState.phase === 'transcribing' ||
      uiState.phase === 'saving'
    ) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
}

export function subscribeLocalMeeting(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const getLocalMeetingSnapshot = (): LocalMeetingUIState => uiState
export const isLocalMeetingRecording = (): boolean =>
  controller.isRecording() || uiState.phase === 'recording' || startingInFlight
export const downloadRecoveryAudio = (): void => triggerRecoveryDownload(uiState.recovery)
export const copyRecoveryText = (): Promise<void> => copyMeetingBody(uiState.recovery?.body)

export function dismissMeetingRecovery(): void {
  controller.cancel()
  emit(IDLE_LOCAL_MEETING_UI)
}

export async function startLocalMeeting(input: {
  scope: NotesScope
  title: string
  participants: string[]
  consentConfirmed: boolean
  onSaved?: (noteId: string) => void
}): Promise<boolean> {
  if (!input.consentConfirmed || startingInFlight || uiState.phase !== 'idle') return false
  if (!navigator.mediaDevices?.getUserMedia) {
    toast.error(
      t('Could not start recording'),
      t('Check microphone permission in your system settings and try again.'),
    )

    return false
  }
  ensureUnloadGuard()
  startingInFlight = true
  announceMeetingStarting()
  emit({ phase: 'starting', title: input.title.trim() || t('Local meeting'), error: null })

  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true })

    activeStream = mic
    activeChunks = []
    activeScope = input.scope
    activeParticipants = input.participants
    activeOnSaved = input.onSaved

    const startedAt = Date.now()
    const recorder = new MediaRecorder(mic)

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) activeChunks.push(event.data)
    }
    recorder.start(1_000)
    activeRecorder = recorder
    controller.start({
      meetingId: crypto.randomUUID(),
      title: input.title.trim() || t('Local meeting'),
      consentConfirmed: true,
      includeSystemAudio: false,
      nowMs: startedAt,
    })
    setMeetingActiveFlag(true)
    elapsedTimer = setInterval(() => {
      const started = controller.getState().startedAtMs ?? startedAt

      emit({ elapsedMs: Math.max(0, Date.now() - started) })
    }, 500)
    warnTimer = setTimeout(() => {
      emit({ warningShown: true })
      toast.info(
        t('2 minutes left'),
        t('Local recordings stop automatically at 20 minutes to keep transcription reliable.'),
      )
    }, WARN_LOCAL_MEETING_MS)
    capTimer = setTimeout(() => {
      toast.info(t('Time limit reached'), t('Stopping and saving your meeting note now.'))
      void stopAndSaveLocalMeeting()
    }, MAX_LOCAL_MEETING_MS)
    emit({ phase: 'recording', elapsedMs: 0, warningShown: false, recovery: null })

    return true
  } catch {
    releaseMedia()
    activeChunks = []
    controller.cancel()
    emit(IDLE_LOCAL_MEETING_UI)
    toast.error(
      t('Could not start recording'),
      t('Check microphone permission in your system settings and try again.'),
    )

    return false
  } finally {
    startingInFlight = false
  }
}

export function cancelLocalMeeting(): void {
  try {
    if (activeRecorder && activeRecorder.state !== 'inactive') activeRecorder.stop()
  } catch {
    // ignore stop failures during cancel
  }
  releaseMedia()
  activeChunks = []
  activeScope = null
  activeParticipants = []
  activeOnSaved = undefined
  controller.cancel()
  emit(IDLE_LOCAL_MEETING_UI)
}

export async function retrySaveMeetingRecovery(): Promise<void> {
  const recovery = uiState.recovery

  if (!recovery) return
  emit({ phase: 'saving', error: null })
  try {
    await saveMeetingNote(recovery)
    controller.markSaved(recovery.noteId)
    toast.success(t('Meeting saved to Notes'), t('Added under the Meetings category.'))
    const onSaved = activeOnSaved

    activeOnSaved = undefined
    emit(IDLE_LOCAL_MEETING_UI)
    onSaved?.(recovery.noteId)
  } catch {
    controller.fail('Could not save meeting note')
    emit({ phase: 'error', error: t('Could not save meeting note') })
    toast.error(
      t('Could not save meeting note'),
      t('Your meeting text is kept here. Retry saving or copy it.'),
    )
  }
}

export async function stopAndSaveLocalMeeting(): Promise<void> {
  if (uiState.phase !== 'recording') return
  const recorder = activeRecorder
  const scope = activeScope
  const participants = [...activeParticipants]
  const snapshot = controller.markTranscribing(Date.now())
  const startedAt = snapshot.startedAtMs ?? Date.now()
  const mimeType = recorder?.mimeType || 'audio/webm'

  emit({ phase: 'transcribing' })
  try {
    await stopRecorderSafely(recorder)
  } finally {
    releaseMedia()
  }

  const blob = new Blob(activeChunks, { type: mimeType })

  activeChunks = []
  if (!scope) {
    controller.cancel()
    emit(IDLE_LOCAL_MEETING_UI)

    return
  }

  const { transcriptLines, transcriptExcerpt, keepAudio } = await transcribeMeetingBlob(
    scope,
    blob,
    mimeType,
    startedAt,
  )
  const recovery = buildMeetingRecovery({
    scope,
    title: snapshot.title,
    startedAt,
    durationMs: snapshot.durationMs,
    participants,
    transcriptLines,
    transcriptExcerpt,
    audioBlob: keepAudio ? blob : null,
    mimeType,
  })

  emit({ phase: 'saving', recovery })
  try {
    await saveMeetingNote(recovery)
    controller.markSaved(recovery.noteId)
    toast.success(
      t('Meeting saved to Notes'),
      keepAudio
        ? t('Added under Meetings. Audio was kept in the bar so you can download it.')
        : t('Added under the Meetings category.'),
    )
    const onSaved = activeOnSaved

    activeOnSaved = undefined
    activeScope = null
    activeParticipants = []
    if (keepAudio) emit({ phase: 'error', error: t('Audio kept for download'), recovery })
    else emit(IDLE_LOCAL_MEETING_UI)
    onSaved?.(recovery.noteId)
  } catch {
    controller.fail('Could not save meeting note')
    emit({
      phase: 'error',
      error: t('Could not save meeting note'),
      recovery: { ...recovery, audioBlob: blob.size > 0 ? blob : null },
    })
    toast.error(
      t('Could not save meeting note'),
      t('Your meeting text is kept here. Retry saving or copy it.'),
    )
  }
}
