import { useRef } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'

import type { ComposerSend, ComposerSendMode } from './composerMentionChips'
import type { ComposerState } from './useComposerState'

export function useComposerSubmit(
  state: ComposerState,
  {
    readOnly,
    sendBlocked,
    onSend,
    clearDraft,
    secretGuard,
  }: {
    readOnly: boolean
    sendBlocked: boolean
    onSend: ComposerSend
    clearDraft: () => void
    secretGuard: { hold: (value: string, proceed: () => void) => boolean }
  },
) {
  const waitPending = useRef(false)

  const clearWaitDraft = useStableCallback((editor: HTMLDivElement, text: string) => {
    if (
      !readOnly &&
      editor.isConnected &&
      state.ref.current === editor &&
      state.readText() === text &&
      state.filePaths.length === 0
    )
      clearDraft()
  })

  function submit(mode?: ComposerSendMode, anyway = false) {
    if (waitPending.current) return
    // Only an offline computer blocks a send the person chose to hold for it (MEP-796).
    if (readOnly || (sendBlocked && mode !== 'computerWait')) return
    if (state.composingRef.current) return
    const v = state.readText().trim()

    if (!v && state.filePaths.length === 0) return
    // Mexerica: a key in the message is held until the person picks (mexerica/paste-secret).
    if (!anyway && secretGuard.hold(v, () => submit(mode, true))) return
    // A send that reports false refused the draft before it went anywhere, so
    // the text, its attachments and its folder chips stay for another try.
    if (mode === 'computerWait') {
      const editor = state.ref.current
      const original = state.readText()

      if (!editor || state.filePaths.length > 0) return

      waitPending.current = onSend(v, [], undefined, {
        mode,
        completeWait: (accepted) => {
          waitPending.current = false
          if (accepted) clearWaitDraft(editor, original)
        },
      })

      return
    }
    if (!onSend(v, state.filePaths, undefined, { mode })) return
    clearDraft()
  }

  return submit
}
