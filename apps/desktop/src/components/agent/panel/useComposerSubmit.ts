// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback.ts'

import { mentionedChipOffsets } from './draftMentionSpans.ts'

import type { ComposerSend, ComposerSendMode } from './composerMentionChips.ts'
import type { DraftMentionSpan } from './draftMentionSpans.ts'
import type { ComposerState } from './useComposerState.ts'

type HeldDraft = {
  editor: HTMLDivElement
  draftKey: string | undefined
  text: string
  files: string[]
  folders: ReadonlySet<string>
  mentions: readonly DraftMentionSpan[]
}

function sameStrings(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((item, i) => item === b[i])
}

function sameSets(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((item) => b.has(item))
}

function sameMentionSpans(a: readonly DraftMentionSpan[], b: readonly DraftMentionSpan[]) {
  return (
    a.length === b.length &&
    a.every(
      (span, i) =>
        span.offset === b[i]?.offset &&
        span.id === b[i]?.id &&
        span.displayName === b[i]?.displayName,
    )
  )
}

export function useComposerSubmit({
  state,
  draftKey,
  readOnly,
  sendBlocked,
  onSend,
  hold,
  clearDraft,
}: {
  state: ComposerState
  draftKey?: string
  readOnly: boolean
  sendBlocked: boolean
  onSend: ComposerSend
  hold: (text: string, send: () => void) => boolean
  clearDraft: () => void
}) {
  const pendingSubmit = useRef(false)

  const clearAsyncDraft = useStableCallback(
    (
      sentFromKey: string | undefined,
      v: string,
      sentMentions: readonly DraftMentionSpan[],
      attached: readonly string[],
    ) => {
      if (
        draftKey === sentFromKey &&
        state.readText().trim() === v &&
        sameMentionSpans(mentionedChipOffsets(state.ref.current), sentMentions)
      )
        state.clearEditor()
      if (draftKey === sentFromKey) {
        state.setFilePaths((paths) => paths.filter((file) => !attached.includes(file)))
        state.setFolderPaths(
          (paths) => new Set([...paths].filter((file) => !attached.includes(file))),
        )
      }
    },
  )
  // Cleared only if the draft is still the one held: text, chips, files, or active chat may have changed meanwhile.
  const clearWaitDraft = useStableCallback((held: HeldDraft) => {
    const current = state.ref.current

    if (
      !readOnly &&
      held.editor.isConnected &&
      current === held.editor &&
      draftKey === held.draftKey &&
      state.readText() === held.text &&
      sameStrings(state.filePaths, held.files) &&
      sameSets(state.folderPaths, held.folders) &&
      sameMentionSpans(mentionedChipOffsets(current), held.mentions)
    )
      clearDraft()
  })

  /** Mexerica (MEP-796): held for an offline computer, cleared only once the server keeps it. */
  function holdForComputer(v: string) {
    const editor = state.ref.current

    if (!editor) return
    const held: HeldDraft = {
      editor,
      draftKey,
      text: state.readText(),
      // Its files upload first and the server keeps them with the held send.
      files: [...state.filePaths],
      folders: new Set(state.folderPaths),
      mentions: mentionedChipOffsets(editor),
    }

    pendingSubmit.current = true
    const started = onSend(v, held.files, undefined, {
      mode: 'computerWait',
      completeWait: (accepted) => {
        pendingSubmit.current = false
        if (accepted) clearWaitDraft(held)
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
    const sentFromKey = draftKey
    const sentMentions = mentionedChipOffsets(state.ref.current)
    const accepted = onSend(v, attached, undefined, { mode })

    if (typeof accepted === 'boolean') {
      if (accepted) clearDraft()

      return
    }
    pendingSubmit.current = true
    void accepted
      .then((sent) => {
        if (sent) clearAsyncDraft(sentFromKey, v, sentMentions, attached)
      })
      .finally(() => {
        pendingSubmit.current = false
      })
  }

  return submit
}
