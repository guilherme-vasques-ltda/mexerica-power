// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../../i18n'
import { isMac } from '../../../lib/platform'
import { LiveCallButton } from '../../../mexerica/voice/live-call/LiveCall'
import { usePersistentDictation } from '../../../mexerica/voice/usePersistentDictation'

import { ComposerVoiceButton } from './ComposerVoiceButton'
import { DictationBar } from './DictationBar'
import { useVoiceDictation } from './useVoiceDictation'
import { dictationInsert, isVoiceShortcut } from './voiceDictation'

import type { VoicePhase } from './useVoiceDictation'
import type { RefObject } from 'react'

export type ComposerVoiceScope = {
  editor: RefObject<HTMLDivElement | null>
  teamId?: string
  draftKey?: string
  conversationLabel?: string
  visible?: boolean
  onOpenConversation?: () => void
  supportsNativeAudio?: boolean
  onAttachFile?: (filePath: string) => void
}

/** Insert at the caret, or at the end when the caret is not in the editor; as typing would. */
function insertAtCaret(editor: HTMLDivElement, text: string) {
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

function ComposerVoiceView({
  editor,
  teamId,
  hero,
  phase,
  elapsedMs,
  levels,
  available,
  onStart,
  onStop,
  onCancel,
  onToggle,
  onPrewarm,
  onAttachAudio,
}: {
  editor: RefObject<HTMLDivElement | null>
  teamId?: string
  hero: boolean
  phase: VoicePhase
  elapsedMs: number
  levels: number[]
  available: boolean
  onStart: () => void
  onStop: (options?: { send?: boolean }) => void
  onCancel: () => void
  onToggle: () => void
  onPrewarm?: () => void
  onAttachAudio?: () => void
}) {
  const idle = phase.kind === 'idle'
  const took = useRef(false)

  useEffect(() => {
    const el = editor.current

    if (!el || !available) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isVoiceShortcut(event, isMac)) return
      event.preventDefault()
      event.stopPropagation()
      onToggle()
    }

    el.addEventListener('keydown', onKeyDown)

    return () => el.removeEventListener('keydown', onKeyDown)
  }, [editor, available, onToggle])

  // When a take ends, however it ends, the keyboard goes back to the editor.
  useEffect(() => {
    if (!idle) took.current = true
    else if (took.current) editor.current?.focus()
  }, [idle, editor])

  if (!available) return <LiveCallButton hero={hero} editor={editor} teamId={teamId} />
  const surface = editor.current?.closest('.composer-surface')

  return (
    <>
      <ComposerVoiceButton hero={hero} onStart={onStart} onPrewarm={onPrewarm} />
      <LiveCallButton hero={hero} editor={editor} teamId={teamId} />
      {!idle &&
        surface &&
        createPortal(
          <div
            className={clsx(
              'absolute inset-0 z-10 flex items-center rounded-[inherit] bg-composer',
              hero ? 'px-5' : 'px-3',
            )}
          >
            <DictationBar
              phase={phase}
              elapsedMs={elapsedMs}
              levels={levels}
              onCancel={onCancel}
              onStop={() => onStop()}
              onSend={() => onStop({ send: true })}
              onAttachAudio={onAttachAudio}
            />
          </div>,
          surface,
        )}
    </>
  )
}

function LocalComposerVoice({
  editor,
  teamId,
  hero,
  onSend,
}: ComposerVoiceScope & { hero: boolean; onSend: () => void }) {
  const voice = useVoiceDictation({
    teamId,
    meter: true,
    onText: (text, { send }) => {
      if (!editor.current) return
      insertAtCaret(editor.current, text)
      if (send) onSend()
    },
  })

  return (
    <ComposerVoiceView
      editor={editor}
      teamId={teamId}
      hero={hero}
      phase={voice.phase}
      elapsedMs={voice.elapsedMs}
      levels={voice.levels}
      available={voice.available}
      onStart={() => void voice.start()}
      onStop={voice.stop}
      onCancel={voice.cancel}
      onToggle={voice.toggle}
    />
  )
}

function PersistentComposerVoice({
  editor,
  teamId,
  hero,
  draftKey,
  conversationLabel,
  visible = true,
  onOpenConversation,
  supportsNativeAudio,
  onAttachFile,
  onSend,
}: ComposerVoiceScope & { draftKey: string; hero: boolean; onSend: () => void }) {
  const voice = usePersistentDictation({
    ownerKey: draftKey,
    draftKey,
    label: conversationLabel ?? t('New conversation'),
    teamId,
    visible,
    supportsNativeAudio,
    onOpenConversation,
    onText: (text) => {
      if (!editor.current) return
      insertAtCaret(editor.current, text)
    },
    onAttachFile,
    onSend,
  })

  return (
    <ComposerVoiceView
      editor={editor}
      teamId={teamId}
      hero={hero}
      phase={voice.phase}
      elapsedMs={voice.elapsedMs}
      levels={voice.levels}
      available={voice.available}
      onStart={() => void voice.start()}
      onStop={voice.stop}
      onCancel={voice.cancel}
      onToggle={voice.toggle}
      onPrewarm={voice.prewarm}
      onAttachAudio={voice.canAttachAudio ? voice.stopAndAttachAudio : undefined}
    />
  )
}

/**
 * The composer's voice input: the microphone button, and mod+shift+U in the editor.
 * A take covers the whole composer with the recording bar, as on iOS: ■ puts the
 * transcript at the caret, and ↑ puts it there and sends, as Enter would.
 */
export function ComposerVoice(props: ComposerVoiceScope & { hero: boolean; onSend: () => void }) {
  if (props.draftKey) return <PersistentComposerVoice {...props} draftKey={props.draftKey} />

  return <LocalComposerVoice {...props} />
}
