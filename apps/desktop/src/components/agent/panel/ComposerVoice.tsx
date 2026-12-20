// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

import { isMac } from '../../../lib/platform'
import { LiveCallButton } from '../../../mexerica/voice/live-call/LiveCall'
import { insertAtCaret } from '../../../mexerica/voice/dictationSessionHelpers'
import { PersistentComposerVoice } from '../../../mexerica/voice/PersistentComposerVoice'

import { ComposerVoiceButton } from './ComposerVoiceButton'
import { DictationBar } from './DictationBar'
import { useVoiceDictation } from './useVoiceDictation'
import { isVoiceShortcut } from './voiceDictation'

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

  // When a take ends, however it ends, the keyboard goes back to the editor.
  useEffect(() => {
    if (!idle) took.current = true
    else if (took.current) editor.current?.focus()
  }, [idle, editor])

  if (!voice.available) return <LiveCallButton hero={hero} editor={editor} teamId={teamId} />
  const surface = editor.current?.closest('.composer-surface')

  return (
    <>
      <ComposerVoiceButton hero={hero} onStart={() => void voice.start()} />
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
            />
          </div>,
          surface,
        )}
    </>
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
