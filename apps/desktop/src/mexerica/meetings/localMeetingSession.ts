// App-level store for bot-free local meeting capture.
// Lives outside the Notes view so navigating away never discards an active recording,
// prevents double-click microphone leaks, notifies global dictation to pause, and retains
// unsaved notes/audio for retry or download if transcription or saving fails.
import { createLocalMeetingController } from '../../../../../packages/personal-areas/src/local-meeting'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { activeTeam } from '../../lib/analytics'
import { MicBusyError, openClaimedMicrophone } from '../voice/micClaim'

import {
  bindUnloadGuard,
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
import type {
  LocalMeetingUIState,
  MeetingRecoverySource,
  PendingMeetingRecovery,
} from './localMeetingSave'

/** Safe ceiling below backend 25 MB / 90 s transcription limits. */
export const MAX_LOCAL_MEETING_MS = 20 * 60_000
export const WARN_LOCAL_MEETING_MS = 18 * 60_000
/** Plenty for speech, and 20 minutes stay near 6 MB: every provider takes them (Google up to 14). */
const MEETING_AUDIO_BITS = 48_000

export { MAX_LOCAL_AUDIO_BYTES } from './localMeetingSave'
export type { LocalMeetingUIState, PendingMeetingRecovery } from './localMeetingSave'

const controller = createLocalMeetingController()
const listeners = new Set<() => void>()

let activeRecorder: MediaRecorder | null = null
let activeStream: MediaStream | null = null
let micRelease: (() => void) | null = null
let activeChunks: Blob[] = []
let activeScope: NotesScope | null = null
let activeParticipants: string[] = []
let activeOnSaved: ((noteId: string) => void) | undefined
let elapsedTimer: ReturnType<typeof setInterval> | null = null
let warnTimer: ReturnType<typeof setTimeout> | null = null
let capTimer: ReturnType<typeof setTimeout> | null = null
let startingInFlight = false
/** Bumped by every start and cancel: a microphone granted to an older attempt is stopped. */
let attempt = 0
let uiState: LocalMeetingUIState = IDLE_LOCAL_MEETING_UI

function emit(patch: Partial<LocalMeetingUIState>): void {
  uiState = { ...uiState, ...patch }
  for (const listener of listeners) listener()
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
  micRelease?.()
  micRelease = null
}

export function subscribeLocalMeeting(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const getLocalMeetingSnapshot = (): LocalMeetingUIState => uiState
export const isLocalMeetingRecording = (): boolean =>
  controller.isRecording() || uiState.phase === 'recording' || startingInFlight
/** A kept meeting belongs to the team it was recorded in; another team never sees it. */
export function recoveryForActiveTeam(): PendingMeetingRecovery | null {
  const { recovery } = uiState

  return recovery && recovery.scope.teamId === activeTeam() ? recovery : null
}
export const downloadRecoveryAudio = (): void => triggerRecoveryDownload(recoveryForActiveTeam())
export const copyRecoveryText = (): Promise<void> => copyMeetingBody(recoveryForActiveTeam()?.body)

export function dismissMeetingRecovery(): void {
  controller.cancel()
  emit(IDLE_LOCAL_MEETING_UI)
}

function startTimers(startedAt: number): void {
  elapsedTimer = setInterval(() => emit({ elapsedMs: Math.max(0, Date.now() - startedAt) }), 500)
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
  bindUnloadGuard(() => uiState.phase !== 'idle')
  const mine = ++attempt
  const title = input.title.trim() || t('Local meeting')

  startingInFlight = true
  announceMeetingStarting()
  emit({ phase: 'starting', title, error: null })

  try {
    const mic = await openClaimedMicrophone(
      'meeting',
      () => mine !== attempt,
      (release) => {
        micRelease = release
      },
    )

    if (!mic) return false
    activeStream = mic
    const chunks: Blob[] = []
    const recorder = new MediaRecorder(mic, { audioBitsPerSecond: MEETING_AUDIO_BITS })

    activeChunks = chunks
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    activeRecorder = recorder
    const ended = () => {
      if (mine === attempt && uiState.phase === 'recording') void stopAndSaveLocalMeeting()
    }

    recorder.addEventListener('stop', ended)
    recorder.addEventListener('error', ended)
    recorder.start(1_000)
    const startedAt = Date.now()

    activeScope = input.scope
    activeParticipants = input.participants
    activeOnSaved = input.onSaved
    controller.start({
      meetingId: crypto.randomUUID(),
      title,
      consentConfirmed: true,
      includeSystemAudio: false,
      nowMs: startedAt,
    })
    startTimers(startedAt)
    emit({ phase: 'recording', elapsedMs: 0, warningShown: false, recovery: null })

    return true
  } catch (cause) {
    if (mine !== attempt) return false
    cancelLocalMeeting()
    toast.error(
      t('Could not start recording'),
      cause instanceof MicBusyError
        ? t('The microphone is already recording in a conversation. Finish that first.')
        : t('Check microphone permission in your system settings and try again.'),
    )

    return false
  } finally {
    if (mine === attempt) startingInFlight = false
  }
}

/** Drops the recording or a start still waiting for the microphone; nothing is transcribed. */
export function cancelLocalMeeting(): void {
  attempt += 1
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
  startingInFlight = false
  controller.cancel()
  emit(IDLE_LOCAL_MEETING_UI)
}

async function saveRecovery(recovery: PendingMeetingRecovery): Promise<void> {
  emit({ phase: 'saving', error: null, recovery })
  try {
    await saveMeetingNote(recovery)
  } catch {
    controller.fail('Could not save meeting note')
    emit({ phase: 'error', error: t('Could not save meeting note'), recovery })
    toast.error(
      t('Could not save meeting note'),
      t('Your meeting text is kept here. Retry saving or copy it.'),
    )

    return
  }
  controller.markSaved(recovery.noteId)
  const audioKept = !recovery.transcribed && recovery.audioBlob !== null

  toast.success(
    t('Meeting saved to Notes'),
    audioKept
      ? t('Added under Meetings. Audio was kept in the bar so you can download it.')
      : t('Added under the Meetings category.'),
  )
  const onSaved = activeOnSaved

  activeOnSaved = undefined
  activeScope = null
  activeParticipants = []
  if (audioKept) emit({ phase: 'error', error: t('Audio kept for download'), recovery })
  else emit(IDLE_LOCAL_MEETING_UI)
  onSaved?.(recovery.noteId)
}

async function transcribeInto(
  source: MeetingRecoverySource,
  audio: Blob,
  noteId?: string,
): Promise<PendingMeetingRecovery> {
  const result = await transcribeMeetingBlob(source, audio)

  return buildMeetingRecovery(source, { ...result, audio }, noteId)
}

/** Saves again; audio that never got a transcript is transcribed again first. */
export async function retrySaveMeetingRecovery(): Promise<void> {
  const recovery = recoveryForActiveTeam()

  if (!recovery) return
  if (recovery.transcribed || !recovery.audioBlob) return saveRecovery(recovery)
  emit({ phase: 'transcribing', error: null })
  await saveRecovery(await transcribeInto(recovery.source, recovery.audioBlob, recovery.noteId))
}

export async function stopAndSaveLocalMeeting(): Promise<void> {
  if (uiState.phase !== 'recording') return
  const recorder = activeRecorder
  const chunks = activeChunks
  const scope = activeScope
  const snapshot = controller.markTranscribing(Date.now())
  const source = {
    scope,
    title: snapshot.title,
    startedAt: snapshot.startedAtMs ?? Date.now(),
    durationMs: snapshot.durationMs,
    participants: [...activeParticipants],
    mimeType: recorder?.mimeType || 'audio/webm',
  }

  emit({ phase: 'transcribing' })
  try {
    await stopRecorderSafely(recorder)
  } finally {
    releaseMedia()
  }
  activeChunks = []
  if (!source.scope) {
    controller.cancel()
    emit(IDLE_LOCAL_MEETING_UI)

    return
  }
  const audio = new Blob(chunks, { type: source.mimeType })

  await saveRecovery(await transcribeInto({ ...source, scope: source.scope }, audio))
}
