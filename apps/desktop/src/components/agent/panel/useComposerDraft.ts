// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef } from 'react'

import { takeDraftLinks, usePendingDraftLinks } from '../../../mexerica/draft-links/pendingLinks.ts'
import { readReviewDraft, restoreReviewDraft } from '../../../mexerica/mention/reviewerDraft.ts'

import { isImageAttachmentPath } from './attachments.ts'
import { loadComposerDraft, saveComposerDraft } from './composerDrafts.ts'
import { insertMentionIntoEditor, restoreEditorText } from './composerSerialize.ts'
import { mentionedChipOffsets } from './draftMentionSpans.ts'
import { mentionedChips } from './messageMentionText.ts'

import type { ComposerDraft } from './composerDrafts.ts'
import type { ComposerState } from './useComposerState'

const SAVE_DELAY_MS = 250

/** Keep the unsent text and attachments of each conversation's composer across switches and reloads. */
export function useComposerDraft(
  state: ComposerState,
  draftKey: string | undefined,
  readOnlyDraftKey?: string,
) {
  const {
    editListenerRef,
    filePaths,
    deferredPreviewPaths,
    folderPaths,
    readText,
    ref,
    restoreAttachments,
    setFolderPaths,
    syncEmpty,
  } = state
  const pending = useRef<{ key: string; draft: ComposerDraft } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const restoredAttachments = useRef<Pick<
    ComposerDraft,
    'filePaths' | 'deferredPreviewPaths'
  > | null>(null)
  const activeKey = useRef<string | undefined>(undefined)
  const loadedOnce = useRef(false)
  const pendingLinks = usePendingDraftLinks(draftKey ?? readOnlyDraftKey)

  function flush() {
    window.clearTimeout(timer.current)
    if (pending.current) saveComposerDraft(pending.current.key, pending.current.draft)
    pending.current = null
  }

  function record() {
    const key = activeKey.current

    if (!key || !ref.current) return
    const attachments = restoredAttachments.current ?? { filePaths, deferredPreviewPaths }
    const mentions = mentionedChips(ref.current)
    const mentionSpans = mentionedChipOffsets(ref.current)
    const reviewer = readReviewDraft(ref.current)

    pending.current = {
      key,
      draft: {
        text: readText(),
        filePaths: attachments.filePaths,
        folderPaths: [...folderPaths],
        ...(attachments.deferredPreviewPaths?.length && {
          deferredPreviewPaths: attachments.deferredPreviewPaths,
        }),
        ...(mentions.length > 0 && { mentions }),
        ...(mentionSpans.length > 0 && { mentionSpans }),
        ...(reviewer && { reviewer }),
      },
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS)
  }

  useLayoutEffect(() => {
    editListenerRef.current = record
  })

  useEffect(() => {
    const el = ref.current

    if (!draftKey || !el) return
    const switched = loadedOnce.current
    const draft = loadComposerDraft(draftKey)

    loadedOnce.current = true
    activeKey.current = draftKey
    if (switched || draft) {
      restoreEditorText(
        el,
        draft?.text ?? '',
        draft?.filePaths.filter(isImageAttachmentPath).length,
        draft?.mentions,
        draft?.mentionSpans,
      )
      if (draft?.reviewer) restoreReviewDraft(el, draft.reviewer)
      const restored = {
        filePaths: draft?.filePaths ?? [],
        deferredPreviewPaths: draft?.deferredPreviewPaths,
      }

      restoredAttachments.current = restored
      restoreAttachments(restored.filePaths, restored.deferredPreviewPaths)
      setFolderPaths(new Set(draft?.folderPaths ?? []))
      syncEmpty()
    }
    // A reload or a closed window never unmounts the composer, so it saves here too.
    window.addEventListener('pagehide', flush)

    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
      activeKey.current = undefined
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  useEffect(() => {
    if (!pendingLinks) return
    if (!draftKey) {
      if (readOnlyDraftKey) takeDraftLinks(readOnlyDraftKey)

      return
    }
    const frame = window.requestAnimationFrame(() => {
      const editor = ref.current

      if (!editor || activeKey.current !== draftKey) return
      const existing = new Set(readText().split(/\s+/u))

      for (const link of takeDraftLinks(draftKey)) {
        if (!existing.has(link)) insertMentionIntoEditor(editor, link, { appendToEnd: true })
      }
      syncEmpty()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [draftKey, pendingLinks, readOnlyDraftKey, readText, ref, syncEmpty])

  useEffect(() => {
    if (restoredAttachments.current) {
      if (filePaths !== restoredAttachments.current.filePaths) return
      restoredAttachments.current = null
    }
    record()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePaths, folderPaths, deferredPreviewPaths])

  return () => {
    const key = activeKey.current

    if (!key) return
    window.clearTimeout(timer.current)
    pending.current = null
    saveComposerDraft(key, { text: '', filePaths: [], folderPaths: [] })
  }
}
