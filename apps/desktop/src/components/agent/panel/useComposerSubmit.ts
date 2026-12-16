// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import type { ComposerSend } from './composerMentionChips.ts'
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

  function submit(mode?: 'queue', anyway = false) {
    if (readOnly || sendBlocked || pendingSubmit.current) return
    if (state.composingRef.current) return
    const v = state.readText().trim()

    if (!v && state.filePaths.length === 0) return
    // Mexerica: a key in the message is held until the person picks (mexerica/paste-secret).
    if (!anyway && hold(v, () => submit(mode, true))) return
    // A send that reports false refused the draft before it went anywhere, so
    // the text, its attachments and its folder chips stay for another try.
    const attached = state.filePaths
    const accepted = onSend(v, attached, undefined, { mode, fromEditor: true })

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
