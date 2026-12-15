// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback.ts'

import type { ComposerSend, ComposerSendMode } from './composerMentionChips.ts'
import type { ComposerState } from './useComposerState.ts'

export function useComposerSubmit({
  state,
  readOnly,
  sendBlocked,
  onSend,
  hold,
  clearDraft,
}: {
  state: ComposerState
  readOnly: boolean
  sendBlocked: boolean
  onSend: ComposerSend
  hold: (text: string, send: () => void) => boolean
  clearDraft: () => void
}) {
  const pendingSubmit = useRef(false)

  // Cleared only if the draft is still the one held: the person may have typed on meanwhile.
  const clearWaitDraft = useStableCallback(
    (editor: HTMLDivElement, text: string, files: readonly string[]) => {
      if (
        !readOnly &&
        editor.isConnected &&
        state.ref.current === editor &&
        state.readText() === text &&
        state.filePaths.join('\n') === files.join('\n')
      )
        clearDraft()
    },
  )

  /** Mexerica (MEP-796): held for an offline computer, cleared only once the server keeps it. */
  function holdForComputer(v: string) {
    const editor = state.ref.current
    const original = state.readText()
    // Its files upload first and the server keeps them with the held send.
    const files = [...state.filePaths]

    if (!editor) return
    pendingSubmit.current = true
    const started = onSend(v, files, undefined, {
      mode: 'computerWait',
      completeWait: (accepted) => {
        pendingSubmit.current = false
        if (accepted) clearWaitDraft(editor, original, files)
      },
    })

    if (typeof started === 'boolean') {
      if (!started) pendingSubmit.current = false

      return
    }
    void started.then(
      (sent) => {
        if (!sent) pendingSubmit.current = false
      },
      () => {
        pendingSubmit.current = false
      },
    )
  }

  function submit(mode?: ComposerSendMode, anyway = false) {
    if (pendingSubmit.current) return
    // Only an offline computer blocks a send the person chose to hold for it (MEP-796).
    if (readOnly || (sendBlocked && mode !== 'computerWait')) return
    if (state.composingRef.current) return
    const v = state.readText().trim()

    if (!v && state.filePaths.length === 0) return
    // Mexerica: a key in the message is held until the person picks (mexerica/paste-secret).
    if (!anyway && hold(v, () => submit(mode, true))) return
    if (mode === 'computerWait') {
      holdForComputer(v)

      return
    }
    // A send that reports false refused the draft before it went anywhere, so
    // the text, its attachments and its folder chips stay for another try.
    const attached = state.filePaths
    const accepted = onSend(v, attached, undefined, { mode })

    if (typeof accepted === 'boolean') {
      if (accepted) clearDraft()

      return
    }
    pendingSubmit.current = true
    void accepted
      .then((sent) => {
        if (!sent) return
        if (state.readText().trim() === v) state.clearEditor()
        state.setFilePaths((paths) => paths.filter((file) => !attached.includes(file)))
        state.setFolderPaths(
          (paths) => new Set([...paths].filter((file) => !attached.includes(file))),
        )
      })
      .finally(() => {
        pendingSubmit.current = false
      })
  }

  return submit
}
