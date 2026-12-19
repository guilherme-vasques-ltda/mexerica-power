// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { loadComposerDraft, saveComposerDraft } from '../../components/agent/panel/composerDrafts'
import { dictationInsert, levelFromSamples } from '../../components/agent/panel/voiceDictation'
import { t } from '../../i18n'

import type { Recording } from './dictation-take'

export type DictationPhase = 'idle' | 'recording' | 'transcribing'
export type DictationAudioMode = 'transcribe' | 'attach'

export type DictationTarget = {
  ownerKey: string
  draftKey: string
  label: string
  teamId?: string
  open?: () => void
  supportsNativeAudio?: boolean
}

export type DictationPresenter = {
  draftKey: string
  visible: boolean
  insertText: (text: string) => void
  attachFile?: (filePath: string) => void
  send: () => void
}

export type DictationSessionSnapshot = {
  phase: DictationPhase
  target: DictationTarget | null
  startedAt: number | null
  elapsedMs: number
  levels: number[]
  activeAudioMode: DictationAudioMode
  presented: boolean
}

export type DictationStartOptions = {
  target: DictationTarget
  canSubscribe: boolean
  checkCanStart?: () => Promise<boolean>
  transcribe: (
    teamId: string | undefined,
    file: Recording,
    prompt: string | undefined,
    discarded: () => boolean,
  ) => Promise<{ text: string; language: string | null }>
}

/** How often the waveform samples the microphone level, matching iOS. */
const METER_MS = 60

export const NO_METER = () => {
  // Nothing to stop.
}

/** Why the microphone would not start, in actionable words. */
export function microphoneHelp(cause: unknown): string {
  const name = (cause as { name?: unknown } | null)?.name

  if (name === 'NotAllowedError' || name === 'SecurityError')
    return t('Allow Nuphos to use the microphone in System Settings, then try again.')
  if (name === 'NotFoundError') return t('No microphone was found.')

  return t('The microphone could not be started.')
}

/**
 * Samples the stream's level every `METER_MS` into `onLevel`, through an
 * `AnalyserNode` on the same stream. Returns a cleanup function.
 */
export function meterStream(stream: MediaStream, onLevel: (level: number) => void): () => void {
  const context = new AudioContext()

  if (context.state === 'suspended')
    context.resume().catch(() => {
      // Waveform stays flat; recording is unaffected.
    })
  const analyser = context.createAnalyser()

  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Uint8Array(analyser.fftSize)
  const id = setInterval(() => {
    analyser.getByteTimeDomainData(samples)
    onLevel(levelFromSamples(samples))
  }, METER_MS)

  return () => {
    clearInterval(id)
    context.close().catch(() => {
      // Already closed: nothing left to release.
    })
  }
}

/** Appends a transcript strictly into the originating conversation's draft. */
export function saveTranscriptDraft(draftKey: string, text: string): void {
  const existing = loadComposerDraft(draftKey) ?? {
    text: '',
    filePaths: [],
    folderPaths: [],
  }
  const piece = dictationInsert(text, existing.text)

  if (!piece) return
  saveComposerDraft(draftKey, {
    ...existing,
    text: `${existing.text}${piece}`,
  })
}

/** Appends a saved native audio attachment path strictly into the originating draft. */
export function saveAudioDraft(draftKey: string, filePath: string): void {
  const existing = loadComposerDraft(draftKey) ?? {
    text: '',
    filePaths: [],
    folderPaths: [],
  }

  if (existing.filePaths.includes(filePath)) return
  saveComposerDraft(draftKey, {
    ...existing,
    filePaths: [...existing.filePaths, filePath],
  })
}
