// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

import { ComposerVoiceButton } from '../../components/agent/panel/ComposerVoiceButton'
import { DictationBar } from '../../components/agent/panel/DictationBar'
import { isVoiceShortcut } from '../../components/agent/panel/voiceDictation'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'

import { appendTextToHiddenEditor, insertAtCaret } from './dictationSessionHelpers'
import { LiveCallButton } from './live-call/LiveCall'
import { usePersistentDictation } from './usePersistentDictation'

import type { ComposerVoiceScope } from '../../components/agent/panel/ComposerVoice'

/**
 * Composer voice control backed by the global persistent dictation session.
 * Uses a per-instance `ownerKey` so split panes showing the same conversation
 * do not collide, while still targeting the same `draftKey`.
 */
export function PersistentComposerVoice({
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
  const ownerKey = useId()
  const voice = usePersistentDictation({
    ownerKey,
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
    onAppendHidden: (text) => {
      if (!editor.current) return
      appendTextToHiddenEditor(editor.current, text)
    },
    onAttachFile,
    onSend,
  })
  const { toggle, available } = voice
  const idle = voice.phase.kind === 'idle'
  const took = useRef(false)

  useEffect(() => {
    const el = editor.current

    if (!el || !available) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isVoiceShortcut(event, isMac)) return
      event.preventDefault()
      event.stopPropagation()
      toggle()
    }

    el.addEventListener('keydown', onKeyDown)

    return () => el.removeEventListener('keydown', onKeyDown)
  }, [editor, available, toggle])

  // When a take ends on the visible composer, return keyboard focus to the editor.
  useEffect(() => {
    if (!idle) took.current = true
    else if (took.current && visible) editor.current?.focus()
  }, [idle, visible, editor])

  if (!available) return <LiveCallButton hero={hero} editor={editor} teamId={teamId} />
  const surface = editor.current?.closest('.composer-surface')

  return (
    <>
      <ComposerVoiceButton
        hero={hero}
        onStart={() => void voice.start()}
        onPrewarm={voice.prewarm}
      />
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
              phase={voice.phase}
              elapsedMs={voice.elapsedMs}
              levels={voice.levels}
              onCancel={voice.cancel}
              onStop={() => voice.stop()}
              onSend={() => voice.stop({ send: true })}
              onAttachAudio={voice.canAttachAudio ? voice.stopAndAttachAudio : undefined}
            />
          </div>,
          surface,
        )}
    </>
  )
}
