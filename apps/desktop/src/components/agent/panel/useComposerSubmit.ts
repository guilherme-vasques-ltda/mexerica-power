// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import { readReviewDraft } from '../../../mexerica/mention/reviewerDraft.ts'
import { useStableCallback } from '../../../hooks/useStableCallback.ts'
import { confirmPlainScheduleText } from '../../../mexerica/quota-schedule/draft'

import { loadComposerDraft, saveComposerDraft } from './composerDrafts.ts'
import { mentionedChipOffsets } from './draftMentionSpans.ts'

import type { ReviewDraft } from '../../../mexerica/mention/reviewerDraft.ts'
import type { ComposerSend, ComposerSendMode } from './composerMentionChips.ts'
import type { DraftMentionSpan } from './draftMentionSpans.ts'
import type { ComposerState } from './useComposerState.ts'

export type ComposerSubmitMode = ComposerSendMode | 'quotaSchedule'

type HeldDraft = {
  editor: HTMLDivElement
  draftKey: string | undefined
  text: string
  files: string[]
  folders: ReadonlySet<string>
  mentions: readonly DraftMentionSpan[]
  reviewer?: ReviewDraft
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

function draftMatchesRecord(
  held: HeldDraft,
  draft: {
    text: string
    filePaths: readonly string[]
    folderPaths: ReadonlySet<string>
    mentions: readonly DraftMentionSpan[]
    reviewer?: ReviewDraft
  },
) {
  return (
    draft.text === held.text &&
    sameStrings(draft.filePaths, held.files) &&
    sameSets(draft.folderPaths, held.folders) &&
    sameMentionSpans(draft.mentions, held.mentions) &&
    draft.reviewer?.model === held.reviewer?.model &&
    draft.reviewer?.runtimeId === held.reviewer?.runtimeId
  )
}

function clearStoredHeldDraft(held: HeldDraft) {
  if (!held.draftKey) return false
  const stored = loadComposerDraft(held.draftKey)

  if (!stored) return false
  if (
    !draftMatchesRecord(held, {
      text: stored.text,
      filePaths: stored.filePaths,
      folderPaths: new Set(stored.folderPaths),
      mentions: stored.mentionSpans ?? [],
      reviewer: stored.reviewer,
    })
  )
    return false
  saveComposerDraft(held.draftKey, { text: '', filePaths: [], folderPaths: [] })

  return true
}

export function useComposerSubmit({
  state,
  draftKey,
  readOnly,
  sendBlocked,
  composeOutgoing,
  onClearExtra,
  onSend,
  onSchedule,
  onLocalCommand,
  hold,
  waitForPaste,
  clearDraft,
}: {
  state: ComposerState
  draftKey?: string
  readOnly: boolean
  sendBlocked: boolean
  composeOutgoing?: (text: string) => string
  onClearExtra?: (key?: string) => void
  onSend: ComposerSend
  onSchedule?: (text: string) => Promise<boolean>
  onLocalCommand?: (text: string, attachments: number) => boolean | null
  hold: (text: string, send: () => void) => boolean
  /** Null with no paste being read; otherwise whether the send that waits for it went out. */
  waitForPaste: (mode?: ComposerSendMode) => boolean | Promise<boolean> | null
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
        onClearExtra?.()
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
      draftKey === held.draftKey
    ) {
      if (
        !state.hasPendingAttachmentEdit() &&
        draftMatchesRecord(held, {
          text: state.readText(),
          filePaths: state.filePaths,
          folderPaths: state.folderPaths,
          mentions: mentionedChipOffsets(current),
          reviewer: readReviewDraft(current),
        })
      )
        clearDraft()

      return
    }
    const cleared = clearStoredHeldDraft(held)

    if (!held.reviewer || cleared) onClearExtra?.(held.draftKey)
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
      files: [...state.readFilePaths()],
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

  // A prepared worktree takes the draft only after IPC. Regular sends keep their synchronous result.
  // eslint-disable-next-line sonarjs/function-return-type
  function submit(mode?: ComposerSubmitMode, anyway = false): boolean | Promise<boolean> {
    if (pendingSubmit.current) return false
    if (readOnly || state.composingRef.current) return false
    if (mode === 'quotaSchedule') {
      const text = state.readText().trim()

      const fromKey = draftKey
      const mentions = mentionedChipOffsets(state.ref.current)

      if (!onSchedule || !text) return false
      if (
        !confirmPlainScheduleText(
          text,
          Boolean(
            mentions.length || state.readFilePaths().length || state.hasPendingAttachmentEdit(),
          ),
        )
      )
        return false
      if (
        !anyway &&
        hold(text, () => {
          Promise.resolve(submit(mode, true)).catch(() => {})
        })
      )
        return false
      pendingSubmit.current = true

      return onSchedule(text)
        .then((accepted) => {
          if (accepted) clearAsyncDraft(fromKey, text, mentions, [])

          return accepted
        })
        .finally(() => {
          pendingSubmit.current = false
        })
    }
    if (sendBlocked && mode !== 'computerWait' && !onLocalCommand) return false
    const waiting = waitForPaste(mode)

    if (waiting !== null) return waiting
    const raw = state.readText().trim()
    const v = composeOutgoing ? composeOutgoing(raw) : raw
    const attached = state.readFilePaths()

    const local = onLocalCommand?.(
      raw,
      attached.length + state.folderPaths.size + Number(v !== raw),
    )

    if (local != null) {
      if (local) clearDraft()

      return local
    }
    // Only an offline computer blocks a send the person chose to hold for it (MEP-796).
    if (sendBlocked && mode !== 'computerWait') return false
    if (!v && attached.length === 0) return false
    // Mexerica: a key in the message is held until the person picks (mexerica/paste-secret).
    if (
      !anyway &&
      hold(v, () => {
        Promise.resolve(submit(mode, true)).catch(() => {})
      })
    )
      return false
    if (mode === 'computerWait') {
      holdForComputer(v)

      return true
    }
    // A send that reports false refused the draft before it went anywhere, so
    // the text, its attachments and its folder chips stay for another try.
    const sentFromKey = draftKey
    const editor = state.ref.current
    const sentMentions = mentionedChipOffsets(editor)
    const reviewer = readReviewDraft(editor)
    const reviewDraft =
      editor && reviewer
        ? {
            editor,
            draftKey,
            text: state.readText(),
            files: [...state.filePaths],
            folders: new Set(state.folderPaths),
            mentions: sentMentions,
            reviewer,
          }
        : undefined
    const accepted = onSend(v, attached, undefined, { mode })

    if (typeof accepted === 'boolean') {
      if (accepted) clearDraft()

      return accepted
    }
    pendingSubmit.current = true

    return accepted
      .then((sent) => {
        if (sent && reviewDraft) clearWaitDraft(reviewDraft)
        else if (sent) clearAsyncDraft(sentFromKey, raw, sentMentions, attached)

        return sent
      })
      .finally(() => {
        pendingSubmit.current = false
      })
  }

  return submit
}
