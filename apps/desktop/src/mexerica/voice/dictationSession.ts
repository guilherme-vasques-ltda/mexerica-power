// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  MAX_RECORDING_MS,
  appendLevel,
  recordingMimeType,
} from '../../components/agent/panel/voiceDictation'
import { createTakes } from '../../components/agent/panel/voiceTakes'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { finalizeDictationRecording, notifyActiveElsewhere } from './dictationDelivery'
import { NO_METER, meterStream, microphoneHelp, tryStop } from './dictationSessionHelpers'
import { openClaimedMicrophone } from './micClaim'

import type {
  DictationAudioMode,
  DictationPresenter,
  DictationSessionSnapshot,
  DictationStartOptions,
  DictationTarget,
} from './dictationSessionHelpers'

export type {
  DictationAudioMode,
  DictationPresenter,
  DictationSessionSnapshot,
  DictationStartOptions,
  DictationTarget,
} from './dictationSessionHelpers'

type Listener = () => void

const listeners = new Set<Listener>()
const presenters = new Map<string, DictationPresenter>()
const takes = createTakes()

let recorder: MediaRecorder | null = null
let activeStream: MediaStream | null = null
let micRelease: (() => void) | null = null
let stopMeter: () => void = NO_METER
let durationTimer: ReturnType<typeof setInterval> | null = null
let attemptSeq = 0
let opening = false
let canSubscribeRef = true
let windowListenersBound = false

const IDLE_SNAPSHOT: DictationSessionSnapshot = {
  phase: 'idle',
  target: null,
  startedAt: null,
  elapsedMs: 0,
  levels: [],
  activeAudioMode: 'transcribe',
  presented: false,
}

let snapshot: DictationSessionSnapshot = IDLE_SNAPSHOT

function isTargetPresented(target: DictationTarget | null): boolean {
  return target ? Boolean(presenters.get(target.ownerKey)?.visible) : false
}

function emit(patch?: Partial<DictationSessionSnapshot>): void {
  const nextTarget = patch && 'target' in patch ? (patch.target ?? null) : snapshot.target

  snapshot = { ...snapshot, ...patch, presented: isTargetPresented(nextTarget) }
  for (const listener of listeners) listener()
}

function stopActiveResources(): void {
  if (durationTimer !== null) {
    clearInterval(durationTimer)
    durationTimer = null
  }
  const releaseMeter = stopMeter

  stopMeter = NO_METER
  releaseMeter()
  if (activeStream) {
    for (const track of activeStream.getTracks()) track.stop()
    activeStream = null
  }
  micRelease?.()
  micRelease = null
}

function resetToIdle(): void {
  stopActiveResources()
  recorder = null
  opening = false
  emit(IDLE_SNAPSHOT)
}

function handleWindowUnload(): void {
  if (snapshot.phase !== 'idle' || opening || activeStream) cancelDictationSession()
}

function ensureWindowListeners(): void {
  if (windowListenersBound || typeof window === 'undefined') return
  windowListenersBound = true
  window.addEventListener('pagehide', handleWindowUnload)
}

export function subscribeDictationSession(listener: Listener): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function getDictationSessionSnapshot(): DictationSessionSnapshot {
  return snapshot
}

export function registerDictationPresenter(
  ownerKey: string,
  presenter: DictationPresenter,
): () => void {
  presenters.set(ownerKey, presenter)
  if (snapshot.target?.ownerKey === ownerKey) emit()

  return () => {
    if (presenters.get(ownerKey) !== presenter) return
    presenters.delete(ownerKey)
    if (snapshot.target?.ownerKey === ownerKey) emit()
  }
}

export function stopDictationSession(options?: {
  send?: boolean
  mode?: DictationAudioMode
}): void {
  if (recorder?.state !== 'recording') return
  const nextMode: DictationAudioMode =
    options?.mode === 'attach' && snapshot.target?.supportsNativeAudio ? 'attach' : 'transcribe'

  if (nextMode !== snapshot.activeAudioMode) emit({ activeAudioMode: nextMode })
  takes.stop({ send: nextMode === 'transcribe' && options?.send === true })
  if (!tryStop(recorder)) resetToIdle()
}

export function cancelDictationSession(): void {
  attemptSeq += 1
  takes.discard()
  stopActiveResources()
  if (recorder?.state === 'recording' && tryStop(recorder)) return
  resetToIdle()
}

export async function startDictationSession(options: DictationStartOptions): Promise<void> {
  const { target, transcribe } = options

  if (snapshot.phase !== 'idle' || opening || recorder) {
    if (snapshot.target && snapshot.target.ownerKey !== target.ownerKey)
      notifyActiveElsewhere(snapshot.target)

    return
  }
  ensureWindowListeners()
  const attempt = ++attemptSeq

  opening = true
  canSubscribeRef = options.canSubscribe
  if (options.checkCanStart && !(await options.checkCanStart())) {
    if (attempt === attemptSeq) opening = false

    return
  }
  if (attempt !== attemptSeq) return

  let stream: MediaStream | null

  try {
    stream = await openClaimedMicrophone(
      'chat',
      () => attempt !== attemptSeq,
      (release) => {
        micRelease = release
      },
    )
  } catch (cause) {
    if (attempt === attemptSeq) toast.error(t('Voice input could not start'), microphoneHelp(cause))

    return
  } finally {
    if (attempt === attemptSeq) opening = false
  }
  if (!stream || attempt !== attemptSeq) return
  activeStream = stream

  const mimeType = recordingMimeType((type) => MediaRecorder.isTypeSupported(type))
  let media: MediaRecorder

  try {
    media = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  } catch (cause) {
    stopActiveResources()
    toast.error(t('Voice input could not start'), microphoneHelp(cause))

    return
  }

  const chunks: Blob[] = []
  const id = takes.begin()
  let atLimit = false

  stopMeter = NO_METER
  try {
    stopMeter = meterStream(stream, (level) => {
      if (!takes.isCurrent(id) || snapshot.phase !== 'recording') return
      emit({ levels: appendLevel(snapshot.levels, level) })
    })
  } catch {
    stopMeter = NO_METER
  }

  media.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  media.onerror = () => {
    if (takes.isCurrent(id)) cancelDictationSession()
  }

  media.onstop = () => {
    const mode = snapshot.activeAudioMode
    const finishedTarget = snapshot.target ?? target

    stopActiveResources()
    recorder = null
    if (!takes.isCurrent(id) || chunks.length === 0) {
      resetToIdle()

      return
    }
    const type = media.mimeType !== '' ? media.mimeType : (mimeType ?? 'audio/webm')

    emit({ phase: 'transcribing', elapsedMs: 0 })
    void finalizeDictationRecording({
      id,
      mode,
      target: finishedTarget,
      chunks,
      type,
      seconds: snapshot.startedAt ? (Date.now() - snapshot.startedAt) / 1000 : undefined,
      takes,
      presenters,
      transcribe,
      canSubscribe: canSubscribeRef,
      getCurrentUserId: options.getCurrentUserId,
      onDone: resetToIdle,
      atLimit,
    })
  }

  const startedAt = Date.now()

  recorder = media
  try {
    media.start(1000)
  } catch (cause) {
    resetToIdle()
    toast.error(t('Voice input could not start'), microphoneHelp(cause))

    return
  }
  emit({
    phase: 'recording',
    target,
    startedAt,
    elapsedMs: 0,
    levels: [],
    activeAudioMode: 'transcribe',
  })
  durationTimer = setInterval(() => {
    const elapsedMs = Date.now() - startedAt

    emit({ elapsedMs })
    if (elapsedMs < MAX_RECORDING_MS || media.state !== 'recording') return
    atLimit = true
    stopDictationSession()
  }, 500)
}

/** Resets all global session state and removes window listeners (for unit tests). */
export function resetDictationSession(): void {
  attemptSeq += 1
  takes.discard()
  if (recorder?.state === 'recording') tryStop(recorder)
  stopActiveResources()
  recorder = null
  opening = false
  canSubscribeRef = true
  presenters.clear()
  if (windowListenersBound && typeof window !== 'undefined') {
    window.removeEventListener('pagehide', handleWindowUnload)
    windowListenersBound = false
  }
  emit(IDLE_SNAPSHOT)
}
