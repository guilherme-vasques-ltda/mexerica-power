// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { loadComposerDraft, saveComposerDraft } from '../../components/agent/panel/composerDrafts'
import { dictationInsert, levelFromSamples } from '../../components/agent/panel/voiceDictation'
import { t } from '../../i18n'

import { isMicrophoneMissing, microphoneMissingText } from './microphone'

import type { Recording } from './dictation-take'

export type DictationPhase = 'idle' | 'recording' | 'transcribing'
export type DictationAudioMode = 'transcribe' | 'attach'

export type DictationTarget = {
  ownerKey: string
  draftKey: string
  label: string
  teamId?: string
  userId?: string
  open?: () => void
  supportsNativeAudio?: boolean
}

export type DictationPresenter = {
  draftKey: string
  visible: boolean
  insertText: (text: string) => void
  appendHidden?: (text: string) => void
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
  getCurrentUserId?: () => string | undefined
  checkCanStart?: () => Promise<boolean>
  transcribe: (
    teamId: string | undefined,
    file: Recording,
    prompt: string | undefined,
    discarded: () => boolean,
    signal: AbortSignal,
  ) => Promise<{ text: string; language: string | null }>
}

/** How often the waveform samples the microphone level, matching iOS. */
const METER_MS = 60

export const NO_METER = () => {
  // Nothing to stop.
}

/** Why the microphone would not start, in actionable words. */
/** A recorder that throws on stop never fires `stop`, so the caller releases the microphone. */
export function tryStop(media: MediaRecorder): boolean {
  try {
    media.stop()

    return true
  } catch {
    return false
  }
}

export function microphoneHelp(cause: unknown): string {
  const name = (cause as { name?: unknown } | null)?.name

  if (name === 'NotAllowedError' || name === 'SecurityError')
    return t('Allow Nuphos to use the microphone in System Settings, then try again.')
  if (isMicrophoneMissing(cause)) return microphoneMissingText()
  if (name === 'NotFoundError') return t('No microphone was found.')
  if (name === 'MicBusyError')
    return t('The microphone is already recording in a conversation. Finish that first.')

  return t('The microphone could not be started.')
}

/**
 * Samples the stream's level every `METER_MS` into `onLevel`, through an
 * `AnalyserNode` on the same stream. Returns what stops it. A context that
 * starts suspended is resumed, or the waveform would stay flat.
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

/** Insert at the caret, or at the end when the caret is not in the editor; as typing would. */
export function insertAtCaret(editor: HTMLDivElement, text: string): void {
  const selection = window.getSelection()

  editor.focus()
  if (!selection) return
  if (!selection.rangeCount || !editor.contains(selection.anchorNode)) {
    const end = document.createRange()

    end.selectNodeContents(editor)
    end.collapse(false)
    selection.removeAllRanges()
    selection.addRange(end)
  }
  const caret = selection.getRangeAt(0)
  const before = document.createRange()

  before.selectNodeContents(editor)
  before.setEnd(caret.startContainer, caret.startOffset)
  const piece = dictationInsert(text, before.toString())

  // execCommand keeps undo and fires the editor's input handling, like a paste.
  if (piece) document.execCommand('insertText', false, piece)
}

/** Puts the caret after whatever is selected, so text that arrives late replaces nothing. */
export function keepSelectedText(): void {
  const selection = window.getSelection()

  if (selection?.rangeCount) selection.collapseToEnd()
}

/**
 * Appends transcribed text to a mounted-but-hidden editor without stealing focus,
 * mutating the active window selection, or running `execCommand`.
 */
export function appendTextToHiddenEditor(editor: HTMLDivElement, text: string): void {
  const piece = dictationInsert(text, editor.textContent ?? '')

  if (!piece) return
  editor.appendChild(document.createTextNode(piece))
  editor.dispatchEvent(new Event('input', { bubbles: true }))
}
